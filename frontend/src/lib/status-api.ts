import { apiFetch } from "@/lib/api";

export interface StatusViewer {
  id: string;
  full_name: string;
  avatar_url: string | null;
  viewed_at: string;
}

export interface StatusItem {
  id: string;
  user_id: string;
  author_name: string;
  author_avatar_url: string | null;
  content_type: "text" | "image";
  content: string | null;
  media_filename: string | null;
  media_content_type: string | null;
  media_size: number | null;
  media_url: string | null;
  background_color: string;
  expires_at: string;
  created_at: string;
  view_count: number;
  viewers: StatusViewer[];
}

export interface StatusAuthorGroup {
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  statuses: StatusItem[];
  has_unseen: boolean;
}

export function listStatuses() {
  return apiFetch<StatusAuthorGroup[]>("/status");
}

export function listMyStatuses() {
  return apiFetch<StatusItem[]>("/status/me");
}

export function createStatus(input: {
  content_type: "text" | "image";
  content: string | null;
  background_color: "rose" | "violet" | "amber" | "emerald" | "sky";
  media_key?: string;
  media_filename?: string;
  media_content_type?: string;
  media_size?: number;
}) {
  return apiFetch<StatusItem>("/status", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function markStatusViewed(statusId: string) {
  return apiFetch<{ status_id: string; viewed: boolean; viewed_at?: string }>(
    `/status/${encodeURIComponent(statusId)}/view`,
    { method: "POST" }
  );
}

export function deleteStatus(statusId: string) {
  return apiFetch<void>(`/status/${encodeURIComponent(statusId)}`, { method: "DELETE" });
}
