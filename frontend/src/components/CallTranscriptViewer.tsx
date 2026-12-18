"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  CallTranscript,
  RecordingSession,
  getCallRecording,
  getCallTranscript,
  requestCallSummary,
  requestCallTranscription,
  setCallRecordingFavorite,
} from "@/lib/call-recording-api";
import CallSummaryCard from "@/components/CallSummaryCard";

interface CallTranscriptViewerProps {
  callId: string;
  summaryStream: string;
  refreshKey: number;
}

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${minutes}:${remaining.toString().padStart(2, "0")}`;
}

export default function CallTranscriptViewer({
  callId,
  summaryStream,
  refreshKey,
}: CallTranscriptViewerProps) {
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState<RecordingSession | null>(null);
  const [transcript, setTranscript] = useState<CallTranscript | null>(null);
  const [busy, setBusy] = useState(false);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [recordingResult, transcriptResult] = await Promise.all([
        getCallRecording(callId),
        getCallTranscript(callId),
      ]);
      setRecording(recordingResult);
      setTranscript(transcriptResult);
      setError(null);
    } catch (requestError) {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : "Could not load the call recording details.",
      );
    }
  }, [callId]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh, refreshKey]);

  useEffect(() => {
    if (
      !open ||
      !recording ||
      !["processing"].includes(recording.status) &&
        !["pending", "processing"].includes(transcript?.status || "")
    ) {
      return;
    }
    const timer = setTimeout(() => void refresh(), 3000);
    return () => clearTimeout(timer);
  }, [open, recording, refresh, transcript?.status]);

  const transcribe = async () => {
    setBusy(true);
    setError(null);
    try {
      await requestCallTranscription(callId);
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : "Could not start transcription.");
    } finally {
      setBusy(false);
    }
  };

  const summarize = async () => {
    setSummaryBusy(true);
    setError(null);
    try {
      await requestCallSummary(callId);
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : "Could not start AI notes.");
    } finally {
      setSummaryBusy(false);
    }
  };

  const toggleFavorite = async () => {
    if (!recording) return;
    try {
      const result = await setCallRecordingFavorite(callId, !recording.is_favorite);
      setRecording((current) => current ? { ...current, is_favorite: result.is_favorite } : current);
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : "Could not update recording retention.");
    }
  };

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="text-xs font-medium underline underline-offset-2"
      >
        {open ? "Hide recording details" : "Recording, transcript & notes"}
      </button>
      {open && (
        <section className="mt-2 w-full min-w-0 rounded-xl border border-stone-200 bg-white p-3 text-stone-800">
          {error && <p role="alert" className="mb-2 text-xs text-rose-700">{error}</p>}
          {recording?.media_url && (
            <div className="mb-3">
              {recording.content_type.startsWith("video/") ? (
                <video controls playsInline src={recording.media_url} className="max-h-64 w-full rounded-lg bg-black" />
              ) : (
                <audio controls src={recording.media_url} className="w-full" />
              )}
              <button
                type="button"
                onClick={() => void toggleFavorite()}
                className="mt-2 text-xs font-medium underline"
              >
                {recording.is_favorite ? "Remove from saved recordings" : "Keep recording beyond 30 days"}
              </button>
            </div>
          )}
          {recording?.status === "processing" && (
            <p className="text-xs text-stone-500">Recording saved. Preparing transcription…</p>
          )}
          {recording?.status === "transcription_failed" && !transcript?.full_text && (
            <p className="text-xs text-amber-800">Transcription needs a retry; the recording is still available.</p>
          )}
          {transcript?.status === "ready" && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-700">
                Transcript{transcript.language ? ` · ${transcript.language}` : ""}
              </h3>
              <div className="mt-2 max-h-64 space-y-2 overflow-auto text-xs">
                {transcript.segments.length
                  ? transcript.segments.map((segment, index) => (
                      <p key={`${segment.start}-${index}`}>
                        <time className="mr-2 text-stone-500">{formatTime(segment.start)}</time>
                        {segment.text}
                      </p>
                    ))
                  : <p className="whitespace-pre-wrap">{transcript.full_text}</p>}
              </div>
            </div>
          )}
          {(!transcript || transcript.status === "not_started" || transcript.status === "failed") && (
            <div className="mt-2">
              <p className="text-xs text-stone-600">
                {transcript?.error_code
                  ? `Transcription unavailable (${transcript.error_code}).`
                  : "Transcribe this recording with Whisper."}
              </p>
              <button
                type="button"
                onClick={() => void transcribe()}
                disabled={busy || recording?.status === "recording"}
                className="mt-2 rounded-lg bg-stone-900 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
              >
                {busy ? "Starting…" : "Transcribe"}
              </button>
            </div>
          )}
          {transcript?.status === "ready" && (
            <CallSummaryCard
              summary={transcript.summary}
              streamText={summaryStream}
              busy={summaryBusy || transcript.summary?.status === "processing"}
              onGenerate={() => void summarize()}
            />
          )}
          {recording?.status === "upload_failed" && (
            <p className="mt-2 text-xs text-rose-700">This recording upload was not completed.</p>
          )}
        </section>
      )}
    </div>
  );
}
