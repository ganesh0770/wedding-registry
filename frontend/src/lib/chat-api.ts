import { apiFetch } from "@/lib/api";

export interface ChatUser {
  id: string;
  full_name: string;
  avatar_url: string | null;
  last_seen_at: string | null;
  is_ai: boolean;
}

export interface ChatParticipant extends ChatUser {
  joined_at: string;
  last_read_at: string;
  role: "admin" | "member";
}

export interface MessageReactionGroup {
  emoji: string;
  count: number;
  user_reacted: boolean;
}

export interface ReplyPreview {
  id: string;
  sender_name: string;
  snippet: string;
  media_content_type: string | null;
  media_thumbnail_url: string | null;
  is_deleted: boolean;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  sender_avatar_url: string | null;
  sender_is_ai: boolean;
  content: string | null;
  message_type: "text" | "image" | "file" | "voice" | "payment_request" | "call" | "missed_call" | "rejected_call" | "broadcast";
  media_key: string | null;
  media_filename: string | null;
  media_content_type: string | null;
  media_size: number | null;
  duration_seconds: number | null;
  transcript_text: string | null;
  reply_to_message_id: string | null;
  reply_to: ReplyPreview | null;
  reactions: MessageReactionGroup[];
  broadcast_message_id?: string | null;
  media_url: string | null;
  payment_amount_cents: number | null;
  payment_currency: string | null;
  payment_status: "pending" | "paid" | "cancelled" | null;
  payment_checkout_url: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
}

export interface ChatConversation {
  id: string;
  is_group: boolean;
  name: string | null;
  created_at: string;
  participants: ChatParticipant[];
  last_message: ChatMessage | null;
  unread_count: number;
}

export interface ChatSocketEvent {
  type: string;
  conversation_id?: string;
  message?: ChatMessage;
  message_id?: string;
  for_everyone?: boolean;
  emoji?: string;
  reactions?: MessageReactionGroup[];
  user_id?: string;
  user_name?: string;
  online?: boolean | string[];
  last_seen_at?: string | null;
  read_at?: string;
  action?: "member_added" | "member_removed";
  content?: string;
  error?: string;
  call_id?: string;
  from_user_id?: string;
  from_user_name?: string;
  to_user_id?: string;
  media?: "audio" | "video";
  offer?: RTCSessionDescriptionInit;
  answer?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit | null;
  reason?: "timeout" | "cancelled";
  channel_id?: string;
  post_id?: string;
  post?: unknown;
  recording_id?: string;
  requested_by_user_id?: string | null;
  consented_user_ids?: string[];
  all_consented?: boolean;
  declined?: boolean;
  content_type?: string;
  status?: string;
  error_code?: string;
  summary_text?: string;
  action_items?: string[];
  broadcast_id?: string;
  broadcast_message_id?: string;
  sent_count?: number;
  skipped_muted_count?: number;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

export function listChatConversations() {
  return apiFetch<ChatConversation[]>("/chat/conversations");
}

export function searchChatUsers(query: string) {
  return apiFetch<ChatUser[]>(`/chat/users?query=${encodeURIComponent(query)}`);
}

export function createChatConversation(input: {
  participant_ids: string[];
  is_group: boolean;
  name: string | null;
}) {
  return apiFetch<{ id: string; reused: boolean }>("/chat/conversations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function startAIConversation() {
  return apiFetch<{ id: string; reused: boolean }>("/chat/ai/start", { method: "POST" });
}

export function addChatParticipant(conversationId: string, userId: string) {
  return apiFetch<{ conversation_id: string; user_id: string; role: "member" }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/participants?user_id=${encodeURIComponent(userId)}`,
    { method: "POST" }
  );
}

export function removeChatParticipant(conversationId: string, userId: string) {
  return apiFetch<{ conversation_id: string; user_id: string; removed: boolean }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/participants/${encodeURIComponent(userId)}`,
    { method: "DELETE" }
  );
}

export function listChatMessages(conversationId: string, before?: string) {
  const params = new URLSearchParams({ limit: "50" });
  if (before) params.set("before", before);
  return apiFetch<ChatMessage[]>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/messages?${params.toString()}`
  );
}

export function listChatMessagesAround(conversationId: string, messageId: string) {
  const params = new URLSearchParams({ limit: "50", around: messageId });
  return apiFetch<ChatMessage[]>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/messages?${params.toString()}`
  );
}

export function sendChatMessage(conversationId: string, content: string, replyToMessageId?: string) {
  return sendChatMessagePayload(conversationId, {
    content,
    message_type: "text",
    reply_to_message_id: replyToMessageId,
  });
}

export function sendChatMessagePayload(
  conversationId: string,
  payload: {
    content: string | null;
    message_type: "text" | "image" | "file" | "voice";
    media_key?: string;
    media_filename?: string;
    media_content_type?: string;
    media_size?: number;
    duration_seconds?: number;
    reply_to_message_id?: string;
  }
) {
  return apiFetch<ChatMessage>(`/chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function toggleChatMessageReaction(messageId: string, emoji: string) {
  return apiFetch<{
    message_id: string;
    emoji: string;
    action: "added" | "removed";
    reactions: MessageReactionGroup[];
  }>(`/chat/messages/${encodeURIComponent(messageId)}/reactions`, {
    method: "POST",
    body: JSON.stringify({ emoji }),
  });
}

export function removeChatMessageReaction(messageId: string, emoji: string) {
  return apiFetch<{
    message_id: string;
    emoji: string;
    removed: boolean;
    reactions: MessageReactionGroup[];
  }>(
    `/chat/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}`,
    { method: "DELETE" },
  );
}

export function listChatMessageReactions(messageId: string) {
  return apiFetch<MessageReactionGroup[]>(
    `/chat/messages/${encodeURIComponent(messageId)}/reactions`,
  );
}

export function updateChatMessage(messageId: string, content: string) {
  return apiFetch<ChatMessage>(`/chat/messages/${encodeURIComponent(messageId)}`, {
    method: "PATCH",
    body: JSON.stringify({ content }),
  });
}

export function deleteChatMessage(messageId: string, forEveryone: boolean) {
  return apiFetch<{
    message_id: string;
    for_everyone: boolean;
    hidden: boolean;
    message: ChatMessage | null;
  }>(`/chat/messages/${encodeURIComponent(messageId)}?for_everyone=${forEveryone}`, {
    method: "DELETE",
  });
}

export function restoreChatMessage(messageId: string) {
  return apiFetch<ChatMessage>(`/chat/messages/${encodeURIComponent(messageId)}/restore`, {
    method: "POST",
  });
}

export function transcribeVoiceMessage(conversationId: string, messageId: string) {
  return apiFetch<{ message_id: string; transcript_text: string }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/transcribe`,
    { method: "POST" },
  );
}

export function requestChatPayment(
  conversationId: string,
  input: { amount_cents: number; description: string }
) {
  return apiFetch<ChatMessage>(`/chat/conversations/${encodeURIComponent(conversationId)}/payment-request`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getChatMediaUploadUrl(filename: string, contentType: string) {
  return apiFetch<{ upload_url: string; key: string; expires_in: number }>(
    `/chat/media/presign?filename=${encodeURIComponent(filename)}&content_type=${encodeURIComponent(contentType)}`,
    { method: "POST" }
  );
}

export function markChatConversationRead(conversationId: string) {
  return apiFetch<{ conversation_id: string; last_read_at: string }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/read`,
    { method: "POST" }
  );
}

export async function getChatSocketUrl() {
  const { token } = await apiFetch<{ token: string; expires_in: number }>("/auth/ws-token");
  const socketUrl = new URL(API_BASE);
  socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";
  socketUrl.pathname = `${socketUrl.pathname.replace(/\/$/, "")}/chat/ws`;
  socketUrl.search = "";
  socketUrl.hash = "";
  socketUrl.searchParams.set("token", token);
  return socketUrl.toString();
}
