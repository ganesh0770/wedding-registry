"use client";

import { useRef, useState } from "react";

interface VoicePlayerProps {
  src: string | null;
  durationSeconds: number | null;
  transcriptText: string | null;
  onTranscribe?: () => void;
  transcribing?: boolean;
}

export function VoicePlayer({
  src,
  durationSeconds,
  transcriptText,
  onTranscribe,
  transcribing = false,
}: VoicePlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState("1");

  const setPlaybackSpeed = (value: string) => {
    setSpeed(value);
    if (audioRef.current) audioRef.current.playbackRate = Number(value);
  };

  return (
    <div className="min-w-0 max-w-full rounded-xl bg-black/5 p-2.5">
      {src ? (
        <audio
          ref={audioRef}
          src={src}
          controls
          preload="metadata"
          className="block h-10 w-64 max-w-full"
          aria-label="Voice message audio player"
        />
      ) : (
        <p className="text-xs italic">Voice message unavailable. Storage may not be configured.</p>
      )}
      <div className="mt-1 flex items-center justify-between gap-2 text-xs">
        <span className="text-stone-600">{durationSeconds ? `${Math.floor(durationSeconds / 60)}:${String(durationSeconds % 60).padStart(2, "0")}` : "Voice message"}</span>
        <label className="flex items-center gap-1 text-stone-600">
          Speed
          <select
            aria-label="Playback speed"
            value={speed}
            onChange={(event) => setPlaybackSpeed(event.target.value)}
            className="rounded border border-stone-300 bg-white px-1 py-0.5"
          >
            <option value="0.75">0.75×</option>
            <option value="1">1×</option>
            <option value="1.25">1.25×</option>
            <option value="1.5">1.5×</option>
            <option value="2">2×</option>
          </select>
        </label>
      </div>
      {transcriptText !== null && transcriptText !== "" && (
        <p className="mt-2 border-t border-stone-300/70 pt-2 text-xs leading-relaxed text-stone-700">
          <span className="font-semibold">Transcript: </span>{transcriptText}
        </p>
      )}
      {transcriptText === "" && (
        <p className="mt-2 border-t border-stone-300/70 pt-2 text-xs italic text-stone-600">No speech was detected.</p>
      )}
      {transcriptText === null && onTranscribe && src && (
        <button
          type="button"
          disabled={transcribing}
          onClick={onTranscribe}
          className="mt-2 rounded-full border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-white disabled:opacity-50"
        >
          {transcribing ? "Transcribing…" : "Transcribe"}
        </button>
      )}
    </div>
  );
}
