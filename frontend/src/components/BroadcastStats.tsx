"use client";

import { BroadcastStats as BroadcastStatsData } from "@/lib/broadcast-api";

export default function BroadcastStats({ stats }: { stats: BroadcastStatsData }) {
  const totals = [
    ["Messages sent", stats.sent],
    ["Delivered", stats.delivered],
    ["Read", stats.read],
    ["Replies", stats.replied],
  ] as const;

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="font-serif text-xl text-stone-900">Announcement stats</h2>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {totals.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-stone-50 p-3">
            <p className="text-xs text-stone-500">{label}</p>
            <p className="mt-1 text-xl font-semibold text-stone-900">{value}</p>
          </div>
        ))}
      </div>
      <ul className="mt-4 divide-y divide-stone-100">
        {stats.recipients.map((recipient) => (
          <li key={recipient.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="font-medium text-stone-800">
              {recipient.full_name}{recipient.muted ? " · muted" : ""}
            </span>
            <span className="text-xs text-stone-600">
              {recipient.delivered}/{recipient.sent} delivered · {recipient.read} read · {recipient.replied} replied
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
