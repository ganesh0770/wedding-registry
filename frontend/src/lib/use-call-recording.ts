"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CallRecordingSession } from "@/lib/recording";
import { setCallRecordingConsent } from "@/lib/call-recording-api";
import { ChatSocketEvent } from "@/lib/chat-api";
import { CallState } from "@/lib/use-webrtc-call";

export interface CallRecordingControlState {
  status: "idle" | "waiting_consent" | "recording" | "processing" | "failed";
  showConsentModal: boolean;
  error: string | null;
  requestedByUserId: string | null;
  recordingId: string | null;
  ownsRecording: boolean;
}

const initialState: CallRecordingControlState = {
  status: "idle",
  showConsentModal: false,
  error: null,
  requestedByUserId: null,
  recordingId: null,
  ownsRecording: false,
};

export function useCallRecording(
  call: CallState | null,
  localStream: MediaStream | null,
  remoteStream: MediaStream | null,
  userId: string | undefined,
) {
  const [state, setState] = useState(initialState);
  const sessionRef = useRef<CallRecordingSession | null>(null);
  const startPendingRef = useRef(false);

  const startLocalRecording = useCallback(async () => {
    if (!call || !userId || !localStream || !remoteStream || startPendingRef.current) return;
    startPendingRef.current = true;
    try {
      const session = await CallRecordingSession.start(
        call.callId,
        localStream,
        remoteStream,
        call.media,
      );
      sessionRef.current = session;
      setState((current) => ({
        ...current,
        status: "recording",
        showConsentModal: false,
        error: null,
        recordingId: session.recordingId,
        ownsRecording: true,
      }));
    } catch (error) {
      setState((current) => ({
        ...current,
        status: "failed",
        showConsentModal: false,
        error: error instanceof Error ? error.message : "Could not start call recording.",
      }));
    } finally {
      startPendingRef.current = false;
    }
  }, [call, localStream, remoteStream, userId]);

  const confirmConsent = useCallback(async () => {
    if (!call || !userId) return;
    setState((current) => ({
      ...current,
      status: "waiting_consent",
      showConsentModal: false,
      error: null,
    }));
    try {
      const result = await setCallRecordingConsent(call.callId, true);
      setState((current) => ({
        ...current,
        status: result.all_consented ? current.status : "waiting_consent",
        requestedByUserId: result.requested_by_user_id,
        showConsentModal: false,
      }));
      if (result.all_consented && result.requested_by_user_id === userId) {
        await startLocalRecording();
      }
    } catch (error) {
      setState((current) => ({
        ...current,
        status: "failed",
        showConsentModal: false,
        error: error instanceof Error ? error.message : "Could not save your recording consent.",
      }));
    }
  }, [call, startLocalRecording, userId]);

  const declineConsent = useCallback(async () => {
    if (!call) return;
    setState((current) => ({ ...current, showConsentModal: false }));
    try {
      await setCallRecordingConsent(call.callId, false);
      const session = sessionRef.current;
      sessionRef.current = null;
      if (session) await session.abort();
      setState({ ...initialState, error: "Recording consent was declined or withdrawn." });
    } catch (error) {
      setState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Could not update recording consent.",
      }));
    }
  }, [call]);

  const stopRecording = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) return;
    setState((current) => ({ ...current, error: null }));
    try {
      await session.stopAndFinalize();
      sessionRef.current = null;
      setState((current) => ({
        ...current,
        status: "processing",
        ownsRecording: false,
      }));
    } catch (error) {
      sessionRef.current = null;
      setState((current) => ({
        ...current,
        status: "failed",
        ownsRecording: false,
        error: error instanceof Error ? error.message : "Could not finish uploading the recording.",
      }));
    }
  }, []);

  const handleEvent = useCallback(
    (event: ChatSocketEvent) => {
      if (!call || event.call_id !== call.callId) return;
      if (event.type === "recording_consent_needed") {
        const consented = event.consented_user_ids || [];
        const requester = event.requested_by_user_id || null;
        if (event.declined && requester === userId) {
          setState((current) => ({
            ...current,
            status: "failed",
            requestedByUserId: requester,
            error: "The other participant declined call recording.",
          }));
          return;
        }
        setState((current) => ({
          ...current,
          status: event.all_consented ? current.status : "waiting_consent",
          requestedByUserId: requester,
          showConsentModal:
            !event.all_consented && requester !== userId && !consented.includes(userId || ""),
        }));
        if (event.all_consented && requester === userId) {
          void startLocalRecording();
        }
        return;
      }
      if (event.type === "recording_started") {
        const ownsRecording =
          event.requested_by_user_id === userId || state.ownsRecording;
        setState((current) => ({
          ...current,
          status: "recording",
          recordingId: event.recording_id || current.recordingId,
          ownsRecording,
          error: null,
        }));
        return;
      }
      if (event.type === "recording_stopped") {
        const session = sessionRef.current;
        if (session && event.status !== "processing") {
          sessionRef.current = null;
          void session.abort();
        }
        setState((current) => ({
          ...current,
          status: event.status === "processing" ? "processing" : "failed",
          ownsRecording: false,
          recordingId: event.recording_id || current.recordingId,
          error:
            event.status === "cancelled"
              ? "Recording stopped because consent was withdrawn."
              : event.status === "upload_failed"
                ? "The recording upload was cancelled."
                : current.error,
        }));
        return;
      }
      if (event.type === "call_transcript_ready") {
        setState((current) => ({
          ...current,
          status: current.status === "processing" ? "idle" : current.status,
          ownsRecording: false,
        }));
      }
    },
    [call, startLocalRecording, state.ownsRecording, state.requestedByUserId, userId],
  );

  const requestConsent = useCallback(() => {
    if (!call || call.phase !== "active") return;
    setState((current) => ({
      ...current,
      showConsentModal: true,
      error: null,
    }));
  }, [call]);

  useEffect(() => {
    if (call) return;
    const session = sessionRef.current;
    if (session) void stopRecording();
    setState(initialState);
  }, [call, stopRecording]);

  useEffect(() => {
    if (!sessionRef.current) return;
    const warnBeforeClose = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeClose);
    return () => window.removeEventListener("beforeunload", warnBeforeClose);
  }, [state.status]);

  return {
    state,
    requestConsent,
    confirmConsent,
    declineConsent,
    stopRecording,
    handleEvent,
  };
}
