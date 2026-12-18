import { apiFetch } from "@/lib/api";

export interface Channel {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  is_public: boolean;
  owner_id: string;
  icon_url: string | null;
  created_at: string;
  last_post_at: string | null;
  subscriber_count: number;
  last_post_preview: string | null;
  is_member: boolean;
  is_admin: boolean;
  unread_count: number;
}

export interface ChannelPost {
  id: string;
  channel_id: string;
  sender_id: string;
  sender_name: string;
  content: string;
  media_key: string | null;
  parent_post_id: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface ChannelMember {
  user_id: string;
  full_name: string;
  role: "owner" | "admin" | "member";
  is_banned: boolean;
  joined_at: string;
}

export function listChannels(options: {
  query?: string;
  sort?: "recent" | "popular";
  mine?: boolean;
  limit?: number;
  offset?: number;
} = {}) {
  const params = new URLSearchParams();
  if (options.query) params.set("query", options.query);
  if (options.sort) params.set("sort", options.sort);
  if (options.mine) params.set("mine", "true");
  if (options.limit) params.set("limit", String(options.limit));
  if (options.offset) params.set("offset", String(options.offset));
  return apiFetch<Channel[]>(`/channels?${params.toString()}`);
}

export function createChannel(input: {
  name: string;
  description: string;
  is_public: boolean;
  icon_url?: string | null;
}) {
  return apiFetch<Channel>("/channels", { method: "POST", body: JSON.stringify(input) });
}

export function getChannel(channelId: string) {
  return apiFetch<Channel>(`/channels/${encodeURIComponent(channelId)}`);
}

export function subscribeToChannel(channelId: string) {
  return apiFetch<{ subscribed: boolean }>(`/channels/${encodeURIComponent(channelId)}/subscribe`, {
    method: "POST",
  });
}

export function unsubscribeFromChannel(channelId: string) {
  return apiFetch<{ subscribed: boolean }>(`/channels/${encodeURIComponent(channelId)}/unsubscribe`, {
    method: "POST",
  });
}

export function listChannelPosts(channelId: string, before?: string) {
  const params = new URLSearchParams({ limit: "50" });
  if (before) params.set("before", before);
  return apiFetch<ChannelPost[]>(`/channels/${encodeURIComponent(channelId)}/posts?${params.toString()}`);
}

export function getChannelPost(channelId: string, postId: string) {
  return apiFetch<ChannelPost>(
    `/channels/${encodeURIComponent(channelId)}/posts/${encodeURIComponent(postId)}`
  );
}

export function createChannelPost(
  channelId: string,
  input: { content: string; parent_post_id?: string | null },
) {
  return apiFetch<ChannelPost>(`/channels/${encodeURIComponent(channelId)}/posts`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteChannelPost(channelId: string, postId: string) {
  return apiFetch<{ deleted: boolean }>(
    `/channels/${encodeURIComponent(channelId)}/posts/${encodeURIComponent(postId)}`,
    { method: "DELETE" },
  );
}

export function markChannelRead(channelId: string) {
  return apiFetch<{ channel_id: string; last_read_at: string }>(
    `/channels/${encodeURIComponent(channelId)}/read`,
    { method: "POST" },
  );
}

export function listChannelMembers(channelId: string) {
  return apiFetch<ChannelMember[]>(`/channels/${encodeURIComponent(channelId)}/members`);
}

export function removeChannelMember(channelId: string, userId: string, ban: boolean) {
  const params = new URLSearchParams({ ban: String(ban) });
  return apiFetch<{ removed: boolean; banned: boolean }>(
    `/channels/${encodeURIComponent(channelId)}/members/${encodeURIComponent(userId)}?${params.toString()}`,
    { method: "DELETE" },
  );
}

export function grantChannelAdmin(channelId: string, userId: string) {
  return apiFetch<{ user_id: string; role: "admin" }>(
    `/channels/${encodeURIComponent(channelId)}/members/${encodeURIComponent(userId)}/admin`,
    { method: "POST" },
  );
}
