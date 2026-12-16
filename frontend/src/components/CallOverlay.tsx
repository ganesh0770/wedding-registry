"use client";

import { useEffect, useRef } from "react";
import { Mic, MicOff, PhoneOff, Square, Video, VideoOff } from "lucide-react";
import { CallState } from "@/lib/use-webrtc-call";
import { CallRecordingControlState } from "@/lib/use-call-recording";
import RecordingConsentModal from "@/components/RecordingConsentModal";

interface CallOverlayProps {
  call: CallState;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  cameraEnabled: boolean;
  tabBackgrounded: boolean;
  recordingState: CallRecordingControlState;
  onHangUp: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onRequestRecording: () => void;
  onConfirmRecordingConsent: () => void;
  onDeclineRecordingConsent: () => void;
  onStopRecording: () => void;
}

function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
}

export default function CallOverlay({
  call,
  localStream,
  remoteStream,
  muted,
  cameraEnabled,
  tabBackgrounded,
  recordingState,
  onHangUp,
  onToggleMute,
  onToggleCamera,
  onRequestRecording,
  onConfirmRecordingConsent,
  onDeclineRecordingConsent,
  onStopRecording,
}: CallOverlayProps) {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream;
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream;
  }, [remoteStream]);

  const status =
    call.phase === "calling"
      ? "Calling..."
      : call.phase === "connecting"
        ? "Connecting..."
        : call.phase === "active"
          ? formatDuration(call.durationSeconds)
          : "Incoming call";

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-stone-950/90 p-3 text-white sm:p-6">
      <section className="relative flex h-full max-h-[850px] w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-stone-900">
        <header className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate font-serif text-xl">{call.peerName}</h2>
            <p className="text-sm text-stone-300">
              {call.media === "video" ? "Video call" : "Voice call"} · {status}
            </p>
          </div>
          {call.error && <p className="max-w-sm text-right text-xs text-amber-200">{call.error}</p>}
        </header>
        {recordingState.status === "waiting_consent" && (
          <p className="mx-5 rounded-lg bg-amber-900/60 px-3 py-2 text-xs text-amber-100" aria-live="polite">
            Waiting for both participants to consent to recording.
          </p>
        )}
        {recordingState.status === "recording" && (
          <p className="mx-5 rounded-lg bg-rose-900/70 px-3 py-2 text-xs text-rose-100" aria-live="polite">
            Recording is active. Both participants have consented.
          </p>
        )}
        {recordingState.status === "processing" && (
          <p className="mx-5 rounded-lg bg-violet-900/60 px-3 py-2 text-xs text-violet-100" aria-live="polite">
            Recording saved. Transcription is processing.
          </p>
        )}
        {recordingState.error && (
          <p role="alert" className="mx-5 rounded-lg bg-rose-950 px-3 py-2 text-xs text-rose-100">
            {recordingState.error}
          </p>
        )}
        <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
          {call.media === "video" && remoteStream ? (
            <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-contain" />
          ) : call.media === "audio" ? (
            <audio ref={remoteAudioRef} autoPlay />
          ) : (
            <div className="flex flex-col items-center gap-3 text-stone-300">
              <Video className="h-10 w-10" />
              <span>{call.phase === "calling" ? "Waiting for an answer" : "Connecting video..."}</span>
            </div>
          )}
          {call.media === "video" && (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-4 right-4 aspect-video w-28 rounded-xl border border-white/30 bg-stone-800 object-cover sm:w-48"
            />
          )}
          {tabBackgrounded && (
            <p className="absolute bottom-4 left-4 rounded-lg bg-stone-950/80 px-3 py-2 text-xs text-amber-100">
              Keep EverGift open while calling for the best connection.
            </p>
          )}
        </div>
        <footer className="flex items-center justify-center gap-4 px-5 py-5">
          {call.phase === "active" && (
            <button
              type="button"
              onClick={
                recordingState.status === "recording"
                  ? recordingState.ownsRecording
                    ? onStopRecording
                    : onDeclineRecordingConsent
                  : onRequestRecording
              }
              disabled={recordingState.status === "waiting_consent" || recordingState.status === "processing"}
              className={`inline-flex h-12 items-center justify-center gap-2 rounded-full px-4 text-xs font-medium disabled:opacity-50 ${
                recordingState.status === "recording"
                  ? "bg-rose-700 text-white hover:bg-rose-800"
                  : "bg-stone-700 text-white hover:bg-stone-600"
              }`}
              aria-label={
                recordingState.status === "recording"
                  ? recordingState.ownsRecording
                    ? "Stop call recording"
                    : "Withdraw consent and stop recording"
                  : "Request call recording"
              }
            >
              {recordingState.status === "recording" ? <Square className="h-4 w-4" /> : <span className="h-2 w-2 rounded-full bg-rose-400" />}
              {recordingState.status === "recording"
                ? recordingState.ownsRecording
                  ? "Stop recording"
                  : "Withdraw consent"
                : recordingState.status === "waiting_consent"
                  ? "Waiting for consent"
                  : "Record"}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-stone-700 hover:bg-stone-600"
            aria-label={muted ? "Unmute microphone" : "Mute microphone"}
          >
            {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </button>
          {call.media === "video" && (
            <button
              type="button"
              onClick={onToggleCamera}
              className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-stone-700 hover:bg-stone-600"
              aria-label={cameraEnabled ? "Turn camera off" : "Turn camera on"}
            >
              {cameraEnabled ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onHangUp}
            className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-rose-600 hover:bg-rose-700"
            aria-label="Hang up"
          >
            <PhoneOff className="h-5 w-5" />
          </button>
        </footer>
      </section>
      {recordingState.showConsentModal && (
        <RecordingConsentModal
          busy={false}
          onAccept={onConfirmRecordingConsent}
          onDecline={onDeclineRecordingConsent}
        />
      )}
    </div>
  );
}
