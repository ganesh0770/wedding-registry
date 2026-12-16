"use client";

import { CallSummary } from "@/lib/call-recording-api";

interface CallSummaryCardProps {
  summary: CallSummary | null;
  streamText: string;
  busy: boolean;
  onGenerate: () => void;
}

export default function CallSummaryCard({
  summary,
  streamText,
  busy,
  onGenerate,
}: CallSummaryCardProps) {
  if (!summary && !busy && !streamText) {
    return (
      <button
        type="button"
        onClick={onGenerate}
        className="mt-3 rounded-lg border border-stone-300 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
      >
        Generate AI notes
      </button>
    );
  }

  if (busy || summary?.status === "processing" || streamText) {
    return (
      <div className="mt-3 rounded-lg bg-violet-50 p-3 text-xs text-violet-900" aria-live="polite">
        <p className="font-semibold">Generating call notes…</p>
        {streamText && <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap">{streamText}</pre>}
      </div>
    );
  }

  if (summary?.status === "failed") {
    return (
      <div className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
        <p>AI notes could not be generated{summary.error_code ? ` (${summary.error_code})` : ""}.</p>
        <button type="button" onClick={onGenerate} className="mt-2 font-semibold underline">
          Retry
        </button>
      </div>
    );
  }

  if (summary?.status !== "ready") return null;

  return (
    <section className="mt-3 rounded-lg bg-violet-50 p-3 text-stone-800">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-violet-900">AI call notes</h3>
      <p className="mt-2 whitespace-pre-wrap text-xs">{summary.summary_text}</p>
      {summary.action_items.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold">Action items</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
            {summary.action_items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
