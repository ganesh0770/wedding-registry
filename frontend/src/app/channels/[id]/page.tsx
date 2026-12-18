"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Crown,
  MessageSquareReply,
  Send,
  Shield,
  Trash2,
  Users,
} from "lucide-react";
import ChannelNavigation from "@/components/ChannelNavigation";
import { ApiError } from "@/lib/api";
import {
  Channel,
  ChannelMember,
  ChannelPost,
  createChannelPost,
  deleteChannelPost,
  getChannel,
  getChannelPost,
  grantChannelAdmin,
  listChannelMembers,
  listChannelPosts,
  markChannelRead,
  removeChannelMember,
  subscribeToChannel,
  unsubscribeFromChannel,
} from "@/lib/channel-api";
import { useAuth } from "@/lib/auth-context";
import { ChatSocketEvent } from "@/lib/chat-api";
import { useChatSocket } from "@/lib/use-chat-socket";

function mergePosts(current: ChannelPost[], incoming: ChannelPost[]) {
  const posts = new Map(current.map((post) => [post.id, post]));
  for (const post of incoming) posts.set(post.id, post);
  return [...posts.values()].sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
}

export default function ChannelPage() {
  const params = useParams<{ id: string }>();
  const channelId = params.id;
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetPostId = searchParams.get("post_id");
  const { user, loading } = useAuth();
  const [channel, setChannel] = useState<Channel | null>(null);
  const [posts, setPosts] = useState<ChannelPost[]>([]);
  const [members, setMembers] = useState<ChannelMember[]>([]);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<ChannelPost | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const postsRef = useRef(posts);

  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  useEffect(() => {
    if (!loading && !user)
      router.replace(
        `/login?next=${encodeURIComponent(`/channels/${channelId}`)}`,
      );
  }, [channelId, loading, router, user]);

  const loadChannel = useCallback(async () => {
    const info = await getChannel(channelId);
    setChannel(info);
    if (!info.is_member) {
      setPosts([]);
      setMembers([]);
      return;
    }
    await markChannelRead(channelId);
    const [feed, adminMembers, targetPost] = await Promise.all([
      listChannelPosts(channelId),
      info.is_admin ? listChannelMembers(channelId) : Promise.resolve([]),
      targetPostId
        ? getChannelPost(channelId, targetPostId)
        : Promise.resolve(null),
    ]);
    setPosts(targetPost ? mergePosts(feed, [targetPost]) : feed);
    setHasMore(feed.length === 50);
    setMembers(adminMembers);
    setChannel({ ...info, unread_count: 0 });
  }, [channelId, targetPostId]);

  useEffect(() => {
    if (!user) return;
    void loadChannel().catch((err) =>
      setError(
        err instanceof ApiError ? err.message : "Could not load this channel.",
      ),
    );
  }, [loadChannel, user]);

  const handleSocketEvent = useCallback(
    (event: ChatSocketEvent) => {
      if (event.channel_id !== channelId) return;
      if (event.type === "channel_post" && event.post) {
        const post = event.post as ChannelPost;
        setPosts((current) => mergePosts(current, [post]));
        void markChannelRead(channelId).catch((err) =>
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not update the read cursor.",
          ),
        );
        setChannel((current) =>
          current ? { ...current, unread_count: 0 } : current,
        );
      } else if (event.type === "channel_post_deleted" && event.post_id) {
        setPosts((current) =>
          current.filter((post) => post.id !== event.post_id),
        );
      } else if (
        event.type === "channel_update" &&
        event.action === "member_removed" &&
        event.user_id === user?.id
      ) {
        setChannel((current) =>
          current ? { ...current, is_member: false, is_admin: false } : current,
        );
        setPosts([]);
      }
    },
    [channelId, user?.id],
  );

  useChatSocket(Boolean(user), handleSocketEvent);

  useEffect(() => {
    if (!targetPostId || !posts.some((post) => post.id === targetPostId))
      return;
    const timer = window.setTimeout(
      () =>
        document
          .getElementById(`post-${targetPostId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" }),
      80,
    );
    return () => window.clearTimeout(timer);
  }, [posts, targetPostId]);

  const handleSubscribe = async () => {
    setBusy(true);
    setError(null);
    try {
      await subscribeToChannel(channelId);
      await loadChannel();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not subscribe to this channel.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnsubscribe = async () => {
    setBusy(true);
    setError(null);
    try {
      await unsubscribeFromChannel(channelId);
      setChannel((current) =>
        current ? { ...current, is_member: false, is_admin: false } : current,
      );
      setPosts([]);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not unsubscribe from this channel.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const post = await createChannelPost(channelId, {
        content: draft,
        parent_post_id: replyTo?.id || null,
      });
      setPosts((current) => mergePosts(current, [post]));
      setDraft("");
      setReplyTo(null);
      setChannel((current) =>
        current ? { ...current, last_post_at: post.created_at } : current,
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not publish this post.",
      );
    } finally {
      setBusy(false);
    }
  };

  const loadOlder = async () => {
    const firstPost = postsRef.current[0];
    if (!firstPost) return;
    setLoadingOlder(true);
    try {
      const older = await listChannelPosts(channelId, firstPost.created_at);
      setPosts((current) => mergePosts(current, older));
      setHasMore(older.length === 50);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not load older posts.",
      );
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await deleteChannelPost(channelId, postId);
      setPosts((current) => current.filter((post) => post.id !== postId));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not delete this post.",
      );
    }
  };

  const handleMemberAction = async (member: ChannelMember, ban: boolean) => {
    try {
      await removeChannelMember(channelId, member.user_id, ban);
      setMembers((current) =>
        ban
          ? current.map((item) =>
              item.user_id === member.user_id
                ? { ...item, is_banned: true }
                : item,
            )
          : current.filter((item) => item.user_id !== member.user_id),
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not update this member.",
      );
    }
  };

  const handleGrantAdmin = async (member: ChannelMember) => {
    try {
      await grantChannelAdmin(channelId, member.user_id);
      setMembers((current) =>
        current.map((item) =>
          item.user_id === member.user_id ? { ...item, role: "admin" } : item,
        ),
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not grant admin access.",
      );
    }
  };

  if (loading || !user || !channel) {
    return (
      <div className="p-12 text-center text-sm text-stone-500">
        {error || "Loading channel..."}
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-7xl gap-5 px-4 py-6 sm:px-6 md:grid-cols-[260px_minmax(0,1fr)]">
      <ChannelNavigation />
      <main className="min-w-0">
        <Link
          href="/channels"
          className="inline-flex items-center gap-1 text-sm text-stone-600 hover:text-stone-900"
        >
          <ArrowLeft className="h-4 w-4" /> All channels
        </Link>
        <header className="mt-4 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-rose-800">
                {channel.is_public ? "Public channel" : "Private channel"}
              </p>
              <div className="mt-1 flex items-center gap-3">
                {channel.icon_url && (
                  <img
                    src={channel.icon_url}
                    alt=""
                    className="h-11 w-11 rounded-full object-cover"
                  />
                )}
                <h1 className="break-words font-serif text-3xl text-stone-900">
                  {channel.name}
                </h1>
              </div>
              {channel.description && (
                <p className="mt-2 max-w-2xl text-sm text-stone-600">
                  {channel.description}
                </p>
              )}
              <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-stone-500">
                <Users className="h-3.5 w-3.5" /> {channel.subscriber_count}{" "}
                subscribers
              </p>
            </div>
            {channel.is_member ? (
              <button
                type="button"
                onClick={() => void handleUnsubscribe()}
                disabled={busy || channel.owner_id === user.id}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                {channel.owner_id === user.id ? "Owner" : "Unsubscribe"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSubscribe()}
                disabled={busy}
                className="rounded-xl bg-rose-800 px-4 py-2 text-sm font-medium text-white hover:bg-rose-900 disabled:opacity-50"
              >
                Subscribe
              </button>
            )}
          </div>
        </header>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800"
          >
            {error}
          </p>
        )}

        {!channel.is_member ? (
          <p className="mt-5 rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-600">
            Subscribe to this channel to read its posts and receive updates.
          </p>
        ) : (
          <>
            {channel.is_admin && (
              <form
                onSubmit={handlePost}
                className="mt-5 rounded-2xl border border-stone-200 bg-white p-4"
              >
                {replyTo && (
                  <div className="mb-3 flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600">
                    <span>Replying to {replyTo.sender_name}</span>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="font-semibold underline"
                    >
                      Cancel
                    </button>
                  </div>
                )}
                <label htmlFor="channel-post" className="sr-only">
                  Write a channel post
                </label>
                <textarea
                  id="channel-post"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={10000}
                  rows={3}
                  placeholder="Share an update with your followers..."
                  className="w-full resize-y rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-stone-900 focus:outline-none"
                />
                <div className="mt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={!draft.trim() || busy}
                    className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />{" "}
                    {busy ? "Publishing..." : "Publish"}
                  </button>
                </div>
              </form>
            )}

            {channel.is_admin && (
              <details className="mt-4 rounded-2xl border border-stone-200 bg-white p-4">
                <summary className="cursor-pointer font-medium text-stone-800">
                  <span className="inline-flex items-center gap-2">
                    <Shield className="h-4 w-4" /> Manage members (
                    {members.length})
                  </span>
                </summary>
                <div className="mt-3 space-y-2">
                  {members.map((member) => (
                    <div
                      key={member.user_id}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-2 text-sm"
                    >
                      <span className="flex items-center gap-2 text-stone-700">
                        {member.role === "owner" ? (
                          <Crown className="h-4 w-4 text-amber-700" />
                        ) : (
                          <span className="w-4" />
                        )}
                        {member.full_name}{" "}
                        <span className="text-xs text-stone-400">
                          {member.is_banned ? "banned" : member.role}
                        </span>
                      </span>
                      {member.role !== "owner" && (
                        <div className="flex gap-2">
                          {channel.owner_id === user.id &&
                            member.role !== "admin" &&
                            !member.is_banned && (
                              <button
                                type="button"
                                onClick={() => void handleGrantAdmin(member)}
                                className="text-xs font-medium text-rose-800 hover:underline"
                              >
                                Make admin
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() =>
                              void handleMemberAction(member, !member.is_banned)
                            }
                            className="text-xs font-medium text-rose-800 hover:underline"
                          >
                            {member.is_banned ? "Remove ban" : "Remove / ban"}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </details>
            )}

            <section className="mt-5 space-y-3">
              {hasMore && (
                <button
                  type="button"
                  onClick={() => void loadOlder()}
                  disabled={loadingOlder}
                  className="w-full rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700 disabled:opacity-50"
                >
                  {loadingOlder ? "Loading..." : "Load older posts"}
                </button>
              )}
              {posts.map((post) => {
                const parent = posts.find(
                  (item) => item.id === post.parent_post_id,
                );
                return (
                  <article
                    id={`post-${post.id}`}
                    key={post.id}
                    className={`rounded-2xl border border-stone-200 bg-white p-4 transition-shadow sm:p-5 ${
                      targetPostId === post.id
                        ? "ring-2 ring-rose-400 ring-offset-2"
                        : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-stone-900">
                          {post.sender_name}
                        </p>
                        <time
                          dateTime={post.created_at}
                          className="text-xs text-stone-500"
                        >
                          {new Date(post.created_at).toLocaleString()}
                        </time>
                      </div>
                      <div className="flex items-center gap-2">
                        {channel.is_admin && (
                          <button
                            type="button"
                            onClick={() => setReplyTo(post)}
                            aria-label="Reply to post"
                            className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"
                          >
                            <MessageSquareReply className="h-4 w-4" />
                          </button>
                        )}
                        {channel.is_admin && (
                          <button
                            type="button"
                            onClick={() => void handleDeletePost(post.id)}
                            aria-label="Delete post"
                            className="rounded-lg p-2 text-rose-700 hover:bg-rose-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    {parent && (
                      <p className="mt-3 rounded-lg border-l-2 border-rose-400 bg-stone-50 px-3 py-2 text-xs text-stone-500">
                        Replying to {parent.sender_name}:{" "}
                        {parent.content.slice(0, 120)}
                      </p>
                    )}
                    <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-stone-800">
                      {post.content}
                    </p>
                  </article>
                );
              })}
              {!posts.length && (
                <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
                  No posts yet.
                </p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
