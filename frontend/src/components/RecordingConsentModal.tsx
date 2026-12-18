"use client";

interface RecordingConsentModalProps {
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

export default function RecordingConsentModal({
  busy,
  onAccept,
  onDecline,
}: RecordingConsentModalProps) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-950/70 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="recording-consent-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 text-stone-900 shadow-2xl"
      >
        <h2 id="recording-consent-title" className="font-serif text-2xl">
          Consent to call recording
        </h2>
        <p className="mt-3 text-sm leading-6 text-stone-600">
          This call’s audio and, for video calls, both video streams will be recorded. Recording starts
          only after both participants consent. If OpenAI is configured, the recording is sent to OpenAI
          for transcription and the transcript is sent there for AI notes. Recordings are automatically
          deleted after 30 days unless favorited.
        </p>
        <p className="mt-3 text-xs text-stone-500">
          You can withdraw consent to stop an active recording. Do not consent if you do not want this
          call stored.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onDecline}
            disabled={busy}
            className="rounded-xl border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            Decline
          </button>
          <button
            type="button"
            onClick={onAccept}
            disabled={busy}
            className="rounded-xl bg-rose-800 px-4 py-2 text-sm font-medium text-white hover:bg-rose-900 disabled:opacity-50"
          >
            {busy ? "Saving..." : "I consent"}
          </button>
        </div>
      </section>
    </div>
  );
}
