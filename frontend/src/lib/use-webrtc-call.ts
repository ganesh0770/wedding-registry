"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChatSocketEvent } from "@/lib/chat-api";
import {
  CallMedia,
  captureCallMedia,
  createCallPeerConnection,
  describeCallConnectionFailure,
  stopCallStream,
} from "@/lib/webrtc";

export interface CallState {
  callId: string;
  conversationId: string;
  peerId: string;
  peerName: string;
  media: CallMedia;
  phase: "incoming" | "calling" | "connecting" | "active";
  durationSeconds: number;
  error?: string;
}

interface UseWebRtcCallResult {
  call: CallState | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  cameraEnabled: boolean;
  tabBackgrounded: boolean;
  startCall: (conversationId: string, peerId: string, peerName: string, media: CallMedia) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  hangUp: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  handleCallEvent: (event: ChatSocketEvent) => void;
}

interface PendingCall {
  callId: string;
  offer: RTCSessionDescriptionInit;
}

export function useWebRtcCall(
  sendEvent: (event: Record<string, unknown>) => boolean,
): UseWebRtcCallResult {
  const [call, setCall] = useState<CallState | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [tabBackgrounded, setTabBackgrounded] = useState(false);
  const callRef = useRef<CallState | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingCallRef = useRef<PendingCall | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const candidateQueueRef = useRef<(RTCIceCandidateInit | null)[]>([]);
  const signalingReadyRef = useRef(false);
  const ringTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectedAtRef = useRef<number | null>(null);

  const updateCall = useCallback((next: CallState | null) => {
    callRef.current = next;
    setCall(next);
  }, []);
  const hasCurrentCall = (callId: string) => callRef.current?.callId === callId;
  const markConnecting = useCallback(
    (callId: string) => {
      const current = callRef.current;
      if (current?.callId === callId && current.phase !== "active") {
        updateCall({ ...current, phase: "connecting" });
      }
    },
    [updateCall],
  );

  const closeMedia = useCallback(() => {
    if (ringTimerRef.current) clearTimeout(ringTimerRef.current);
    ringTimerRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    stopCallStream(localStreamRef.current);
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    pendingCallRef.current = null;
    pendingCandidatesRef.current = [];
    candidateQueueRef.current = [];
    signalingReadyRef.current = false;
    connectedAtRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraEnabled(true);
    setTabBackgrounded(false);
  }, []);

  const finishCall = useCallback(() => {
    closeMedia();
    updateCall(null);
  }, [closeMedia, updateCall]);

  const flushCandidates = useCallback(async (peer: RTCPeerConnection) => {
    const candidates = pendingCandidatesRef.current;
    pendingCandidatesRef.current = [];
    for (const candidate of candidates) {
      await peer.addIceCandidate(candidate);
    }
  }, []);

  const flushOutgoingCandidates = useCallback(() => {
    const currentCall = callRef.current;
    if (!currentCall) return;
    signalingReadyRef.current = true;
    for (const candidate of candidateQueueRef.current) {
      sendEvent({
        type: "call_ice",
        call_id: currentCall.callId,
        candidate,
      });
    }
    candidateQueueRef.current = [];
  }, [sendEvent]);

  const setupPeer = useCallback(
    (currentCall: CallState) => {
      const peer = createCallPeerConnection(
        (candidate) => {
          if (!callRef.current || callRef.current.callId !== currentCall.callId) return;
          if (signalingReadyRef.current) {
            sendEvent({ type: "call_ice", call_id: currentCall.callId, candidate });
          } else {
            candidateQueueRef.current.push(candidate);
          }
        },
        (stream) => {
          remoteStreamRef.current = stream;
          setRemoteStream(stream);
        },
        (state) => {
          if (callRef.current?.callId !== currentCall.callId) return;
          if (state === "connected") {
            connectedAtRef.current = Date.now();
            updateCall({
              ...callRef.current!,
              phase: "active",
              error: undefined,
            });
          } else if (state === "failed") {
            updateCall({
              ...callRef.current!,
              error: describeCallConnectionFailure(),
            });
          } else if (state === "disconnected") {
            updateCall({
              ...callRef.current!,
              error: "Your call connection was interrupted. Keep this tab open and check your network.",
            });
          }
        },
      );
      peerRef.current = peer;
      return peer;
    },
    [sendEvent, updateCall],
  );

  const startCall = useCallback(
    async (conversationId: string, peerId: string, peerName: string, media: CallMedia) => {
      if (callRef.current) return;
      const callId = crypto.randomUUID();
      const currentCall: CallState = {
        callId,
        conversationId,
        peerId,
        peerName,
        media,
        phase: "calling",
        durationSeconds: 0,
      };
      updateCall(currentCall);
      try {
        const stream = await captureCallMedia(media);
        if (!hasCurrentCall(callId)) {
          stopCallStream(stream);
          return;
        }
        localStreamRef.current = stream;
        setLocalStream(stream);
        setCameraEnabled(media === "video");
        const peer = setupPeer(currentCall);
        stream.getTracks().forEach((track) => peer.addTrack(track, stream));
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        if (!sendEvent({ type: "call_offer", call_id: callId, conversation_id: conversationId, to_user_id: peerId, media, offer: peer.localDescription })) {
          throw new Error("Chat is reconnecting. Wait until it is connected before placing a call.");
        }
        flushOutgoingCandidates();
        ringTimerRef.current = setTimeout(() => {
          const current = callRef.current;
          if (current?.callId !== callId || current.phase !== "calling") return;
          sendEvent({ type: "call_hangup", call_id: callId, reason: "timeout" });
          finishCall();
        }, 30_000);
      } catch (error) {
        closeMedia();
        updateCall(null);
        throw error;
      }
    },
    [closeMedia, finishCall, flushOutgoingCandidates, sendEvent, setupPeer, updateCall],
  );

  const acceptCall = useCallback(async () => {
    const currentCall = callRef.current;
    const pending = pendingCallRef.current;
    if (!currentCall || currentCall.phase !== "incoming" || !pending) return;
    try {
      const stream = await captureCallMedia(currentCall.media);
      if (!hasCurrentCall(currentCall.callId)) {
        stopCallStream(stream);
        return;
      }
      localStreamRef.current = stream;
      setLocalStream(stream);
      setCameraEnabled(currentCall.media === "video");
      const peer = setupPeer(currentCall);
      stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      await peer.setRemoteDescription(pending.offer);
      await flushCandidates(peer);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      if (!sendEvent({ type: "call_answer", call_id: currentCall.callId, answer: peer.localDescription })) {
        throw new Error("Chat is reconnecting. The call could not be answered.");
      }
      flushOutgoingCandidates();
      if (callRef.current?.callId === currentCall.callId && callRef.current.phase !== "active") {
        updateCall({ ...callRef.current, phase: "connecting", error: undefined });
      }
    } catch (error) {
      sendEvent({ type: "call_reject", call_id: currentCall.callId });
      closeMedia();
      updateCall(null);
      throw error;
    }
  }, [closeMedia, flushCandidates, flushOutgoingCandidates, sendEvent, setupPeer, updateCall]);

  const rejectCall = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    sendEvent({ type: "call_reject", call_id: current.callId });
    finishCall();
  }, [finishCall, sendEvent]);

  const hangUp = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    sendEvent({ type: "call_hangup", call_id: current.callId, reason: "cancelled" });
    finishCall();
  }, [finishCall, sendEvent]);

  const toggleMute = useCallback(() => {
    const nextMuted = !muted;
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  }, [muted]);

  const toggleCamera = useCallback(() => {
    const nextEnabled = !cameraEnabled;
    localStreamRef.current?.getVideoTracks().forEach((track) => {
      track.enabled = nextEnabled;
    });
    setCameraEnabled(nextEnabled);
  }, [cameraEnabled]);

  const handleCallEvent = useCallback(
    (event: ChatSocketEvent) => {
      if (event.type === "call_offer" && event.call_id && event.conversation_id && event.from_user_id) {
        if (callRef.current) {
          sendEvent({ type: "call_reject", call_id: event.call_id });
          return;
        }
        if (!event.offer || (event.media !== "audio" && event.media !== "video")) return;
        pendingCallRef.current = { callId: event.call_id, offer: event.offer };
        updateCall({
          callId: event.call_id,
          conversationId: event.conversation_id,
          peerId: event.from_user_id,
          peerName: event.from_user_name || "EverGift user",
          media: event.media,
          phase: "incoming",
          durationSeconds: 0,
        });
        return;
      }

      const current = callRef.current;
      if (!current || event.call_id !== current.callId) return;
      if (event.type === "call_answered_elsewhere" && current.phase === "incoming") {
        finishCall();
        return;
      }
      if (event.type === "call_answer" && event.answer && peerRef.current) {
        if (ringTimerRef.current) clearTimeout(ringTimerRef.current);
        ringTimerRef.current = null;
        void peerRef.current
          .setRemoteDescription(event.answer)
          .then(() => flushCandidates(peerRef.current!))
          .then(() => {
            flushOutgoingCandidates();
            markConnecting(current.callId);
          })
          .catch(() => updateCall({ ...current, error: "Could not negotiate the call connection." }));
        return;
      }
      if (event.type === "call_ice") {
        const candidate = event.candidate;
        if (!candidate) return;
        if (peerRef.current?.remoteDescription) {
          void peerRef.current.addIceCandidate(candidate).catch(() => {
            updateCall({ ...callRef.current!, error: "Could not apply a network candidate for this call." });
          });
        } else {
          pendingCandidatesRef.current.push(candidate);
        }
        return;
      }
      if (event.type === "call_unavailable" || event.type === "call_reject" || event.type === "call_hangup") {
        finishCall();
      }
    },
    [finishCall, flushCandidates, flushOutgoingCandidates, markConnecting, sendEvent, updateCall],
  );

  useEffect(() => {
    if (call?.phase !== "active") return;
    const timer = setInterval(() => {
      const startedAt = connectedAtRef.current;
      if (startedAt !== null) {
        updateCall({ ...callRef.current!, durationSeconds: Math.floor((Date.now() - startedAt) / 1000) });
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [call?.phase, updateCall]);

  useEffect(() => {
    if (!call) return;
    const updateVisibility = () => setTabBackgrounded(document.hidden);
    document.addEventListener("visibilitychange", updateVisibility);
    updateVisibility();
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, [Boolean(call)]);

  useEffect(() => () => closeMedia(), [closeMedia]);

  return {
    call,
    localStream,
    remoteStream,
    muted,
    cameraEnabled,
    tabBackgrounded,
    startCall,
    acceptCall,
    rejectCall,
    hangUp,
    toggleMute,
    toggleCamera,
    handleCallEvent,
  };
}
