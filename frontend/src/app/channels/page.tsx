"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Users } from "lucide-react";
import ChannelNavigation from "@/components/ChannelNavigation";
import { ApiError } from "@/lib/api";
import {
  Channel,
  createChannel,
  listChannels,
  subscribeToChannel,
} from "@/lib/channel-api";
import { useAuth } from "@/lib/auth-context";

export default function ChannelsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"recent" | "popular">("recent");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [iconUrl, setIconUrl] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [busyChannel, setBusyChannel] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadChannels = useCallback(async () => {
    const results = await listChannels({ query, sort, limit: 30 });
    setChannels(results);
    setHasMore(results.length === 30);
  }, [query, sort]);

  useEffect(() => {
    if (!loading && !user) router.replace("/login?next=%2Fchannels");
  }, [loading, router, user]);

  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      void loadChannels().catch((err) =>
        setError(
          err instanceof ApiError ? err.message : "Could not load channels.",
        ),
      );
    }, 200);
    return () => clearTimeout(timer);
  }, [loadChannels, user]);

  const joinChannel = async (channel: Channel) => {
    setBusyChannel(channel.id);
    setError(null);
    try {
      await subscribeToChannel(channel.id);
      router.push(`/channels/${channel.id}`);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not subscribe to this channel.",
      );
    } finally {
      setBusyChannel(null);
    }
  };

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const results = await listChannels({
        query,
        sort,
        limit: 30,
        offset: channels.length,
      });
      setChannels((current) => [...current, ...results]);
      setHasMore(results.length === 30);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not load more channels.",
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const channel = await createChannel({
        name,
        description,
        is_public: isPublic,
        icon_url: iconUrl.trim() || null,
      });
      router.push(`/channels/${channel.id}`);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not create this channel.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading || !user)
    return (
      <div className="p-12 text-center text-sm text-stone-500">
        Loading channels...
      </div>
    );

  return (
    <div className="mx-auto grid max-w-7xl gap-5 px-4 py-6 sm:px-6 md:grid-cols-[260px_minmax(0,1fr)]">
      <ChannelNavigation compact />
      <main className="min-w-0">
        <Link href="/dashboard" className="mb-3 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-stone-600 hover:bg-stone-100 hover:text-stone-900">
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-rose-800">
              EverGift community
            </p>
            <h1 className="mt-1 font-serif text-3xl text-stone-900">
              Channels
            </h1>
            <p className="mt-1 text-sm text-stone-600">
              Follow announcements and updates from your wedding community.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-stone-800"
          >
            <Plus className="h-4 w-4" /> Create channel
          </button>
        </header>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search channels"
            className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm focus:border-stone-900 focus:outline-none"
          />
          <select
            value={sort}
            onChange={(event) =>
              setSort(event.target.value as "recent" | "popular")
            }
            aria-label="Sort channels"
            className="rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm"
          >
            <option value="recent">Recently active</option>
            <option value="popular">Most subscribers</option>
          </select>
        </div>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800"
          >
            {error}
          </p>
        )}
        <div className="mt-5 grid gap-3">
          {channels.map((channel) => (
            <article
              key={channel.id}
              className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {channel.icon_url && (
                      <img
                        src={channel.icon_url}
                        alt=""
                        className="h-8 w-8 rounded-full object-cover"
                      />
                    )}
                    <h2 className="truncate font-serif text-xl text-stone-900">
                      {channel.name}
                    </h2>
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-stone-600">
                      {channel.is_public ? "Public" : "Private"}
                    </span>
                  </div>
                  {channel.description && (
                    <p className="mt-1 text-sm text-stone-600">
                      {channel.description}
                    </p>
                  )}
                  <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-stone-500">
                    <Users className="h-3.5 w-3.5" /> {channel.subscriber_count}{" "}
                    subscribers
                  </p>
                  {channel.last_post_preview && (
                    <p className="mt-3 line-clamp-2 text-sm text-stone-700">
                      {channel.last_post_preview}
                    </p>
                  )}
                </div>
                {channel.is_member ? (
                  <Link
                    href={`/channels/${channel.id}`}
                    className="shrink-0 rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50"
                  >
                    Open channel
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => void joinChannel(channel)}
                    disabled={busyChannel === channel.id}
                    className="shrink-0 rounded-xl bg-rose-800 px-4 py-2 text-sm font-medium text-white hover:bg-rose-900 disabled:opacity-50"
                  >
                    {busyChannel === channel.id ? "Joining..." : "Subscribe"}
                  </button>
                )}
              </div>
            </article>
          ))}
          {!channels.length && (
            <p className="rounded-2xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">
              No channels match your search yet.
            </p>
          )}
        </div>
        {hasMore && (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className="mt-4 w-full rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            {loadingMore ? "Loading..." : "Load more channels"}
          </button>
        )}
      </main>

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 className="font-serif text-2xl text-stone-900">
              Create a channel
            </h2>
            <label className="mt-5 block text-sm font-medium text-stone-700">
              Name
              <input
                required
                minLength={2}
                maxLength={100}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5"
              />
            </label>
            <label className="mt-4 block text-sm font-medium text-stone-700">
              Description
              <textarea
                maxLength={2000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5"
              />
            </label>
            <label className="mt-4 block text-sm font-medium text-stone-700">
              Icon URL (optional)
              <input
                type="url"
                value={iconUrl}
                onChange={(event) => setIconUrl(event.target.value)}
                maxLength={512}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5"
              />
            </label>
            <label className="mt-4 flex items-center gap-2 text-sm text-stone-700">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(event) => setIsPublic(event.target.checked)}
              />
              Discoverable public channel
            </label>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl px-4 py-2 text-sm text-stone-700 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {saving ? "Creating..." : "Create"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
