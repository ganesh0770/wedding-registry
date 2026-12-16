"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Send, Square, Trash2 } from "lucide-react";

const MAX_DURATION_SECONDS = 300;
const WAVEFORM_BARS = 32;

interface VoicePreview {
  blob: Blob;
  contentType: string;
  durationSeconds: number;
  filename: string;
}

interface VoiceRecorderProps {
  disabled?: boolean;
  onSend: (blob: Blob, filename: string, contentType: string, durationSeconds: number) => Promise<void>;
}

function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function recordingMimeType() {
  const options = [
    { recorderType: "audio/webm;codecs=opus", contentType: "audio/webm", extension: "webm" },
    { recorderType: "audio/mp4", contentType: "audio/mp4", extension: "m4a" },
    { recorderType: "audio/webm", contentType: "audio/webm", extension: "webm" },
  ];
  const supported = options.find((option) => MediaRecorder.isTypeSupported(option.recorderType));
  if (!supported) throw new Error("This browser does not support a compatible voice recording format.");
  return supported;
}

async function createWaveform(blob: Blob): Promise<number[]> {
  const AudioContextConstructor = globalThis.AudioContext;
  if (!AudioContextConstructor) return Array.from({ length: WAVEFORM_BARS }, () => 0.3);
  const context = new AudioContextConstructor();
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    const samples = audio.getChannelData(0);
    const samplesPerBar = Math.max(1, Math.floor(samples.length / WAVEFORM_BARS));
    return Array.from({ length: WAVEFORM_BARS }, (_, index) => {
      const start = index * samplesPerBar;
      const end = Math.min(samples.length, start + samplesPerBar);
      let total = 0;
      for (let sampleIndex = start; sampleIndex < end; sampleIndex += 1) {
        total += Math.abs(samples[sampleIndex]);
      }
      const average = end > start ? total / (end - start) : 0;
      return Math.max(0.15, Math.min(1, average * 3));
    });
  } catch {
    return Array.from({ length: WAVEFORM_BARS }, () => 0.3);
  } finally {
    await context.close();
  }
}

export function VoiceRecorder({ disabled = false, onSend }: VoiceRecorderProps) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const [recording, setRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [preview, setPreview] = useState<VoicePreview | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [waveform, setWaveform] = useState<number[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
  }, []);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      setElapsedSeconds(Math.min(MAX_DURATION_SECONDS, elapsed));
      if (elapsed >= MAX_DURATION_SECONDS) stopRecording();
    }, 250);
    return () => window.clearInterval(timer);
  }, [recording, stopRecording]);

  useEffect(() => {
    if (!preview) {
      setPreviewUrl("");
      setWaveform([]);
      return;
    }
    const url = URL.createObjectURL(preview.blob);
    setPreviewUrl(url);
    let active = true;
    createWaveform(preview.blob).then((values) => {
      if (active) setWaveform(values);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [preview]);

  useEffect(() => () => {
    recorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const startRecording = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice recording is not supported in this browser.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (reason) {
      const denied = reason instanceof DOMException && (reason.name === "NotAllowedError" || reason.name === "SecurityError");
      setError(denied ? "Microphone permission was denied. Allow microphone access and try again." : "Could not access the microphone.");
      return;
    }
    let format: ReturnType<typeof recordingMimeType>;
    try {
      format = recordingMimeType();
    } catch (reason) {
      stream.getTracks().forEach((track) => track.stop());
      setError(reason instanceof Error ? reason.message : "No supported audio format is available.");
      return;
    }
    try {
      const recorder = new MediaRecorder(stream, { mimeType: format.recorderType });
      streamRef.current = stream;
      recorderRef.current = recorder;
      chunksRef.current = [];
      startedAtRef.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
        if (Date.now() - startedAtRef.current >= MAX_DURATION_SECONDS * 1000 && recorder.state === "recording") {
          recorder.stop();
        }
      };
      recorder.onerror = () => setError("Recording stopped unexpectedly. Please try again.");
      recorder.onstop = () => {
        const durationSeconds = Math.min(MAX_DURATION_SECONDS, Math.max(1, Math.ceil((Date.now() - startedAtRef.current) / 1000)));
        const blob = new Blob(chunksRef.current, { type: format.contentType });
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecording(false);
        if (!blob.size) {
          setError("No audio was captured. Check microphone access and try again.");
          return;
        }
        setPreview({
          blob,
          contentType: format.contentType,
          durationSeconds,
          filename: `voice-message.${format.extension}`,
        });
      };
      recorder.start(250);
      setElapsedSeconds(0);
      setRecording(true);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setError("Could not start recording. Please check microphone permissions and try again.");
    }
  };

  const send = async () => {
    if (!preview || uploading) return;
    setUploading(true);
    setError("");
    try {
      await onSend(preview.blob, preview.filename, preview.contentType, preview.durationSeconds);
      setPreview(null);
      setElapsedSeconds(0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not upload the voice message. Retry or discard it.");
    } finally {
      setUploading(false);
    }
  };

  const discard = () => {
    if (!preview || !window.confirm("Discard this recorded voice message?")) return;
    setPreview(null);
    setError("");
    setElapsedSeconds(0);
  };

  return (
    <div className="relative flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={() => recording ? stopRecording() : void startRecording()}
        disabled={disabled || uploading || Boolean(preview)}
        aria-label={recording ? "Stop voice recording" : "Record voice message"}
        title={recording ? "Stop recording" : "Record voice message"}
        className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border sm:h-11 sm:w-11 ${
          recording ? "border-rose-700 bg-rose-50 text-rose-800" : "border-stone-300 text-stone-700 hover:bg-stone-100"
        } disabled:opacity-50`}
      >
        {recording ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-4 w-4" />}
      </button>
      {recording && <span aria-live="polite" className="absolute bottom-full left-0 mb-1 whitespace-nowrap rounded-lg bg-stone-900 px-2 py-1 text-xs text-white">{formatTime(elapsedSeconds)} / 5:00</span>}
      {(preview || error) && (
        <section className="absolute bottom-full right-0 z-30 mb-2 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-stone-200 bg-white p-3 text-stone-800 shadow-xl">
          {preview && (
            <>
              <p className="text-xs font-semibold text-stone-700">Voice message preview · {formatTime(preview.durationSeconds)}</p>
              <div aria-label="Recorded audio waveform" role="img" className="my-2 flex h-8 items-center justify-center gap-1">
                {(waveform.length ? waveform : Array.from({ length: WAVEFORM_BARS }, () => 0.3)).map((height, index) => (
                  <span key={index} className="w-1 rounded-full bg-rose-700" style={{ height: `${Math.max(4, height * 28)}px` }} />
                ))}
              </div>
              {previewUrl && <audio src={previewUrl} controls preload="metadata" className="block h-10 w-full" aria-label="Preview recorded voice message" />}
              <div className="mt-2 flex justify-end gap-2">
                <button type="button" onClick={discard} disabled={uploading} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 disabled:opacity-50">
                  <Trash2 className="h-3.5 w-3.5" /> Discard
                </button>
                <button type="button" onClick={() => void send()} disabled={uploading} className="inline-flex items-center gap-1 rounded-lg bg-rose-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                  <Send className="h-3.5 w-3.5" /> {uploading ? "Uploading…" : error ? "Retry upload" : "Send"}
                </button>
              </div>
            </>
          )}
          {error && <p role="alert" className="mb-2 text-xs text-rose-800">{error}</p>}
        </section>
      )}
    </div>
  );
}
