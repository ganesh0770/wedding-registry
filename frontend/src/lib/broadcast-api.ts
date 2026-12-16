import { apiFetch } from "@/lib/api";

export interface BroadcastTemplate {
  key: "announcement" | "wedding_update" | "registry_reminder" | "thank_you";
  label: string;
}

export interface BroadcastListSummary {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  created_at: string;
  is_owner: boolean;
  muted_at: string | null;
  recipient_count: number;
}

export interface BroadcastRecipient {
  user_id: string;
  full_name: string;
  muted_at: string | null;
}

export interface BroadcastHistoryItem {
  id: string;
  content: string | null;
  message_type: "text" | "image" | "file";
  media_filename: string | null;
  template_key: BroadcastTemplate["key"] | null;
  scheduled_at: string | null;
  sent_at: string | null;
}

export interface BroadcastDetail {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  created_at: string;
  is_owner: boolean;
  muted_at: string | null;
  recipients: BroadcastRecipient[];
  messages: BroadcastHistoryItem[];
}

export interface BroadcastRecipientStats {
  user_id: string;
  full_name: string;
  muted: boolean;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
}

export interface BroadcastStats {
  broadcast_id: string;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  recipients: BroadcastRecipientStats[];
}

export interface BroadcastSendPayload {
  content: string | null;
  message_type: "text" | "image" | "file";
  media_key?: string;
  media_filename?: string;
  media_content_type?: string;
  media_size?: number;
  scheduled_at?: string | null;
  template_key?: BroadcastTemplate["key"] | null;
}

export function listBroadcastLists() {
  return apiFetch<BroadcastListSummary[]>("/broadcasts");
}

export function listBroadcastTemplates() {
  return apiFetch<BroadcastTemplate[]>("/broadcasts/templates");
}

export function createBroadcastList(input: {
  name: string;
  description: string | null;
  recipient_ids: string[];
}) {
  return apiFetch<{ id: string; name: string; recipient_count: number }>("/broadcasts", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getBroadcastDetail(id: string) {
  return apiFetch<BroadcastDetail>(`/broadcasts/${encodeURIComponent(id)}`);
}

export function addBroadcastRecipients(id: string, user_ids: string[]) {
  return apiFetch<{ list_id: string; added_count: number }>(
    `/broadcasts/${encodeURIComponent(id)}/recipients`,
    { method: "POST", body: JSON.stringify({ user_ids }) },
  );
}

export function removeBroadcastRecipient(id: string, userId: string) {
  return apiFetch<{ list_id: string; user_id: string; removed: boolean }>(
    `/broadcasts/${encodeURIComponent(id)}/recipients/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
}

export function setBroadcastMuted(id: string, muted: boolean) {
  return apiFetch<{ list_id: string; muted: boolean }>(
    `/broadcasts/${encodeURIComponent(id)}/mute`,
    { method: "POST", body: JSON.stringify({ muted }) },
  );
}

export function sendBroadcast(id: string, input: BroadcastSendPayload) {
  return apiFetch<{
    id: string;
    status: "scheduled" | "sent";
    scheduled_at?: string;
    sent_count?: number;
    skipped_muted_count?: number;
  }>(`/broadcasts/${encodeURIComponent(id)}/send`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getBroadcastStats(id: string) {
  return apiFetch<BroadcastStats>(`/broadcasts/${encodeURIComponent(id)}/stats`);
}

export function deleteBroadcastList(id: string) {
  return apiFetch<{ id: string; deleted: boolean }>(`/broadcasts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
