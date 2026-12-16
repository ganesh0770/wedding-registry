"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { ApiError } from "@/lib/api";
import { Channel, listChannels } from "@/lib/channel-api";

export default function ChannelNavigation({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const results = await listChannels({ mine: true, limit: 100 });
    setChannels(results);
    setError(null);
  }, []);

  useEffect(() => {
    if (!user) return;
    const update = () =>
      void refresh().catch((err) => setError(err instanceof ApiError ? err.message : "Could not load channels."));
    update();
    const timer = setInterval(update, 30_000);
    return () => clearInterval(timer);
  }, [pathname, refresh, user]);

  const list = (
    <div className={compact ? "max-h-24 space-y-1 overflow-y-auto px-2 pb-2" : "mt-3 space-y-1"}>
      {channels.map((channel) => (
        <Link
          key={channel.id}
          href={`/channels/${channel.id}`}
          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm ${
            pathname === `/channels/${channel.id}` ? "bg-rose-100 text-rose-900" : "text-stone-700 hover:bg-stone-100"
          }`}
        >
          <span className="truncate">{channel.name}</span>
          {channel.unread_count > 0 && (
            <span className="min-w-5 rounded-full bg-rose-700 px-1.5 text-center text-[10px] font-semibold text-white">
              {channel.unread_count > 99 ? "99+" : channel.unread_count}
            </span>
          )}
        </Link>
      ))}
      {!channels.length && <p className="px-2.5 py-2 text-xs text-stone-500">No subscriptions yet.</p>}
      {error && <p className="px-2.5 py-1 text-xs text-rose-700">{error}</p>}
      <Link href="/channels" className="block rounded-lg px-2.5 py-2 text-xs font-medium text-rose-800 hover:bg-rose-50">
        Discover channels
      </Link>
      <Link href="/broadcasts" className="block rounded-lg px-2.5 py-2 text-xs font-medium text-rose-800 hover:bg-rose-50">
        Broadcast lists
      </Link>
    </div>
  );

  if (compact) {
    return (
      <details className="shrink-0 border-b border-stone-200 bg-stone-50">
        <summary className="cursor-pointer px-4 py-2.5 text-sm font-semibold text-stone-800">Channels</summary>
        {list}
      </details>
    );
  }

  return (
    <aside className="rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="font-serif text-xl text-stone-900">Your channels</h2>
      {list}
    </aside>
  );
}
