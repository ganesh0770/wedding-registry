"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  BroadcastDetail,
  BroadcastStats as BroadcastStatsData,
  BroadcastTemplate,
  addBroadcastRecipients,
  deleteBroadcastList,
  getBroadcastDetail,
  getBroadcastStats,
  listBroadcastTemplates,
  removeBroadcastRecipient,
  sendBroadcast,
  setBroadcastMuted,
} from "@/lib/broadcast-api";
import { ChatUser, searchChatUsers } from "@/lib/chat-api";
import BroadcastComposer from "@/components/BroadcastComposer";
import BroadcastStats from "@/components/BroadcastStats";
import { ArrowLeft, Bell, BellOff, Search, Trash2, UserPlus, X } from "lucide-react";

export default function BroadcastDetailPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [detail, setDetail] = useState<BroadcastDetail | null>(null);
  const [stats, setStats] = useState<BroadcastStatsData | null>(null);
  const [templates, setTemplates] = useState<BroadcastTemplate[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ChatUser[]>([]);
  const [selected, setSelected] = useState<ChatUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingRecipients, setSavingRecipients] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const data = await getBroadcastDetail(id);
    setDetail(data);
    if (data.is_owner) setStats(await getBroadcastStats(id));
    else setStats(null);
    setError(null);
  }, [id]);

  useEffect(() => {
    if (!authLoading && !user) router.replace(`/login?next=%2Fbroadcasts%2F${encodeURIComponent(id)}`);
  }, [authLoading, id, router, user]);

  useEffect(() => {
    if (!user || !id) return;
    void Promise.all([refresh(), listBroadcastTemplates()])
      .then(([, templateData]) => setTemplates(templateData))
      .catch((loadError) => setError(loadError instanceof ApiError ? loadError.message : "Could not load this broadcast list."))
      .finally(() => setLoading(false));
  }, [id, refresh, user]);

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

  const addSelected = async () => {
    if (!selected.length) return;
    setSavingRecipients(true);
    setError(null);
    try {
      const result = await addBroadcastRecipients(id, selected.map((recipient) => recipient.id));
      setNotice(`${result.added_count} recipient${result.added_count === 1 ? "" : "s"} added.`);
      setSelected([]);
      setResults([]);
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof ApiError ? saveError.message : "Could not add recipients.");
    } finally {
      setSavingRecipients(false);
    }
  };

  const removeRecipient = async (recipientId: string) => {
    try {
      await removeBroadcastRecipient(id, recipientId);
      await refresh();
    } catch (removeError) {
      setError(removeError instanceof ApiError ? removeError.message : "Could not remove this recipient.");
    }
  };

  const toggleMute = async () => {
    if (!detail) return;
    try {
      await setBroadcastMuted(id, !detail.muted_at);
      await refresh();
    } catch (muteError) {
      setError(muteError instanceof ApiError ? muteError.message : "Could not update broadcast preferences.");
    }
  };

  const send = async (payload: Parameters<typeof sendBroadcast>[1]) => {
    const result = await sendBroadcast(id, payload);
    setNotice(
      result.status === "scheduled"
        ? `Announcement scheduled for ${new Date(result.scheduled_at || "").toLocaleString()}.`
        : `Announcement sent to ${result.sent_count || 0} recipient${result.sent_count === 1 ? "" : "s"}.`,
    );
    await refresh();
  };

  const deleteList = async () => {
    setError(null);
    try {
      await deleteBroadcastList(id);
      router.push("/broadcasts");
    } catch (deleteError) {
      setError(deleteError instanceof ApiError ? deleteError.message : "Could not delete this broadcast list.");
    }
  };

  if (authLoading || !user || loading) {
    return <main className="p-8 text-center text-stone-600">Loading broadcast…</main>;
  }
  if (!detail) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8">
        <p role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-800">{error || "Broadcast list not found."}</p>
        <Link href="/broadcasts" className="mt-4 inline-block text-sm font-medium text-rose-900 underline">Back to lists</Link>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-4 py-6 sm:px-6">
      <Link href="/broadcasts" className="inline-flex items-center gap-2 text-sm font-medium text-rose-900 hover:underline">
        <ArrowLeft className="h-4 w-4" /> All broadcast lists
      </Link>
      <header className="mb-5 mt-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-rose-800">
            {detail.is_owner ? "Your broadcast list" : "Private announcements"}
          </p>
          <h1 className="mt-1 font-serif text-3xl text-stone-900 sm:text-4xl">{detail.name}</h1>
          {detail.description && <p className="mt-2 max-w-2xl text-sm text-stone-600">{detail.description}</p>}
        </div>
        {!detail.is_owner && (
          <button
            type="button"
            onClick={() => void toggleMute()}
            className="inline-flex items-center gap-2 rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-50"
          >
            {detail.muted_at ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            {detail.muted_at ? "Unmute announcements" : "Mute announcements"}
          </button>
        )}
        {detail.is_owner && (
          <button
            type="button"
            onClick={() => void deleteList()}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-3 py-2 text-sm font-medium text-rose-800 hover:bg-rose-50"
          >
            <Trash2 className="h-4 w-4" /> Delete list
          </button>
        )}
      </header>

      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}

      {detail.is_owner ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.85fr)]">
          <div className="space-y-5">
            <BroadcastComposer templates={templates} onSend={send} />
            {stats && <BroadcastStats stats={stats} />}
          </div>
          <aside className="space-y-5">
            <section className="rounded-2xl border border-stone-200 bg-white p-4">
              <h2 className="font-serif text-xl text-stone-900">Recipients ({detail.recipients.length})</h2>
              <ul className="mt-2 divide-y divide-stone-100">
                {detail.recipients.map((recipient) => (
                  <li key={recipient.user_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0 truncate">
                      {recipient.full_name}{recipient.muted_at ? <span className="text-xs text-stone-500"> · muted</span> : null}
                    </span>
                    <button
                      type="button"
                      onClick={() => void removeRecipient(recipient.user_id)}
                      aria-label={`Remove ${recipient.full_name}`}
                      className="rounded-md p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-800"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
              {!detail.recipients.length && <p className="py-3 text-sm text-stone-500">Add recipients to send an announcement.</p>}
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-4">
              <h2 className="font-serif text-xl text-stone-900">Add people</h2>
              <div className="mt-2 flex gap-2">
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void search();
                    }
                  }}
                  aria-label="Search people to add"
                  placeholder="Name or email"
                  className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
                <button type="button" onClick={() => void search()} aria-label="Search recipients" className="rounded-lg border border-stone-300 px-3">
                  <Search className="h-4 w-4" />
                </button>
              </div>
              <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto">
                {results.map((recipient) => {
                  const alreadyAdded = detail.recipients.some((item) => item.user_id === recipient.id);
                  const isSelected = selected.some((item) => item.id === recipient.id);
                  return (
                    <li key={recipient.id}>
                      <button
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => toggleRecipient(recipient)}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${
                          alreadyAdded ? "text-stone-400" : isSelected ? "bg-rose-50 text-rose-900" : "hover:bg-stone-50"
                        }`}
                      >
                        <span>{recipient.full_name}</span>
                        <span className="text-xs">{alreadyAdded ? "Added" : isSelected ? "Selected" : "Add"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!!selected.length && (
                <button
                  type="button"
                  onClick={() => void addSelected()}
                  disabled={savingRecipients}
                  className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" /> {savingRecipients ? "Adding…" : `Add ${selected.length} recipient${selected.length === 1 ? "" : "s"}`}
                </button>
              )}
            </section>
          </aside>

          <section className="rounded-2xl border border-stone-200 bg-white p-4 lg:col-span-2">
            <h2 className="font-serif text-xl text-stone-900">Announcements and schedule</h2>
            <ul className="mt-2 divide-y divide-stone-100">
              {detail.messages.map((message) => (
                <li key={message.id} className="py-3">
                  <p className="whitespace-pre-wrap break-words text-sm text-stone-800">
                    {message.content || message.media_filename || "Media announcement"}
                  </p>
                  <p className="mt-1 text-xs text-stone-500">
                    {message.sent_at
                      ? `Sent ${new Date(message.sent_at).toLocaleString()}`
                      : message.scheduled_at
                        ? `Scheduled for ${new Date(message.scheduled_at).toLocaleString()}`
                        : "Waiting to send"}
                    {message.template_key ? ` · ${templates.find((template) => template.key === message.template_key)?.label || message.template_key}` : ""}
                  </p>
                </li>
              ))}
            </ul>
            {!detail.messages.length && <p className="py-3 text-sm text-stone-500">No announcements yet.</p>}
          </section>
        </div>
      ) : (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
          <h2 className="font-serif text-xl text-stone-900">Announcement history</h2>
          <ul className="mt-3 divide-y divide-stone-100">
            {detail.messages.map((message) => (
              <li key={message.id} className="py-3">
                <p className="whitespace-pre-wrap break-words text-sm text-stone-800">
                  {message.content || message.media_filename || "Media announcement"}
                </p>
                <time dateTime={message.sent_at || undefined} className="mt-1 block text-xs text-stone-500">
                  {message.sent_at ? new Date(message.sent_at).toLocaleString() : ""}
                </time>
              </li>
            ))}
          </ul>
          {!detail.messages.length && <p className="py-4 text-sm text-stone-500">No announcements have been sent yet.</p>}
        </section>
      )}
    </main>
  );
}
