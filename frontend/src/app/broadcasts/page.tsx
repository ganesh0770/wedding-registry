"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  BroadcastListSummary,
  createBroadcastList,
  listBroadcastLists,
  setBroadcastMuted,
} from "@/lib/broadcast-api";
import { ChatUser, searchChatUsers } from "@/lib/chat-api";
import { ArrowLeft, Bell, BellOff, Plus, Search, Users, X } from "lucide-react";

export default function BroadcastsPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [lists, setLists] = useState<BroadcastListSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ChatUser[]>([]);
  const [selected, setSelected] = useState<ChatUser[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const data = await listBroadcastLists();
    setLists(data);
    setError(null);
  }, []);

  useEffect(() => {
    if (!authLoading && !user) router.replace("/login?next=%2Fbroadcasts");
  }, [authLoading, router, user]);

  useEffect(() => {
    if (!user) return;
    void refresh()
      .catch((loadError) => setError(loadError instanceof ApiError ? loadError.message : "Could not load broadcast lists."))
      .finally(() => setLoading(false));
  }, [refresh, user]);

  const search = async () => {
    try {
      setResults(await searchChatUsers(query));
      setError(null);
    } catch (searchError) {
      setError(searchError instanceof ApiError ? searchError.message : "Could not search for recipients.");
    }
  };

  const toggleRecipient = (recipient: ChatUser) => {
    setSelected((current) =>
      current.some((item) => item.id === recipient.id)
        ? current.filter((item) => item.id !== recipient.id)
        : [...current, recipient],
    );
  };

  const createList = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const created = await createBroadcastList({
        name,
        description: description.trim() || null,
        recipient_ids: selected.map((recipient) => recipient.id),
      });
      router.push(`/broadcasts/${created.id}`);
    } catch (createError) {
      setError(createError instanceof ApiError ? createError.message : "Could not create the broadcast list.");
    } finally {
      setCreating(false);
    }
  };

  const toggleMute = async (list: BroadcastListSummary) => {
    try {
      const result = await setBroadcastMuted(list.id, !list.muted_at);
      setLists((current) =>
        current.map((item) =>
          item.id === list.id ? { ...item, muted_at: result.muted ? new Date().toISOString() : null } : item,
        ),
      );
    } catch (muteError) {
      setError(muteError instanceof ApiError ? muteError.message : "Could not update broadcast preferences.");
    }
  };

  if (authLoading || !user) return <main className="p-8 text-center text-stone-600">Loading…</main>;

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-4 py-6 sm:px-6">
      <Link href="/chat" className="inline-flex items-center gap-2 text-sm font-medium text-rose-900 hover:underline">
        <ArrowLeft className="h-4 w-4" /> Back to chat
      </Link>
      <header className="mb-6 mt-4">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-rose-800">EverGift</p>
        <h1 className="mt-1 font-serif text-3xl text-stone-900 sm:text-4xl">Broadcast lists</h1>
        <p className="mt-2 max-w-2xl text-sm text-stone-600">
          Send a private announcement to each recipient in their own one-to-one chat.
        </p>
      </header>

      {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="font-serif text-xl text-stone-900">Your lists and subscriptions</h2>
            <Users className="h-5 w-5 text-rose-800" />
          </div>
          {loading ? (
            <p className="py-6 text-sm text-stone-500">Loading lists…</p>
          ) : lists.length ? (
            <ul className="divide-y divide-stone-100">
              {lists.map((list) => (
                <li key={list.id} className="flex items-center gap-3 py-3">
                  <Link href={`/broadcasts/${list.id}`} className="min-w-0 flex-1 rounded-lg hover:text-rose-900">
                    <span className="block truncate font-semibold">{list.name}</span>
                    <span className="mt-1 block text-xs text-stone-500">
                      {list.is_owner
                        ? `${list.recipient_count} recipient${list.recipient_count === 1 ? "" : "s"}`
                        : `Announcement list${list.muted_at ? " · muted" : ""}`}
                    </span>
                    {list.description && <span className="mt-1 block truncate text-xs text-stone-500">{list.description}</span>}
                  </Link>
                  {!list.is_owner && (
                    <button
                      type="button"
                      onClick={() => void toggleMute(list)}
                      aria-label={list.muted_at ? `Unmute ${list.name}` : `Mute ${list.name}`}
                      className="rounded-lg p-2 text-stone-600 hover:bg-stone-100"
                    >
                      {list.muted_at ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-sm text-stone-500">No lists yet. Create one to send an announcement.</p>
          )}
        </section>

        <form onSubmit={createList} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
          <div>
            <h2 className="font-serif text-xl text-stone-900">Create a list</h2>
            <p className="mt-1 text-xs text-stone-500">Recipients can mute future announcements at any time.</p>
          </div>
          <label className="block text-sm font-medium text-stone-700">
            List name
            <input
              required
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
            />
          </label>
          <label className="block text-sm font-medium text-stone-700">
            Description (optional)
            <input
              maxLength={500}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
            />
          </label>
          <div>
            <label htmlFor="broadcast-search" className="block text-sm font-medium text-stone-700">Add recipients</label>
            <div className="mt-1 flex gap-2">
              <input
                id="broadcast-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void search();
                  }
                }}
                placeholder="Search people by name or email"
                className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
              <button type="button" onClick={() => void search()} className="rounded-lg border border-stone-300 px-3 text-stone-700">
                <Search className="h-4 w-4" />
              </button>
            </div>
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
              {results.map((recipient) => {
                const isSelected = selected.some((item) => item.id === recipient.id);
                return (
                  <li key={recipient.id}>
                    <button
                      type="button"
                      onClick={() => toggleRecipient(recipient)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${
                        isSelected ? "bg-rose-50 text-rose-900" : "hover:bg-stone-50"
                      }`}
                    >
                      <span>{recipient.full_name}</span>
                      <span className="text-xs">{isSelected ? "Added" : "Add"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {!!selected.length && (
              <div className="mt-2 flex flex-wrap gap-2">
                {selected.map((recipient) => (
                  <span key={recipient.id} className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-1 text-xs">
                    {recipient.full_name}
                    <button type="button" onClick={() => toggleRecipient(recipient)} aria-label={`Remove ${recipient.full_name}`}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto"
          >
            <Plus className="h-4 w-4" /> {creating ? "Creating…" : "Create broadcast list"}
          </button>
        </form>
      </div>
    </main>
  );
}
