import { apiFetch } from "@/lib/api";
import { User } from "@/lib/types";

export interface AdminReport {
  id: string;
  reporter_id: string | null;
  target_type: "message" | "user";
  target_id: string;
  reason: string;
  status: "open" | "resolved" | "dismissed" | "appealed";
  created_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
}

export interface AdminAnalytics {
  dau: number;
  mau: number;
  messages_per_day: { date: string; count: number }[];
  media_bytes: number;
}

export interface AdminAuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AdminFeatureFlag {
  key: string;
  scope: string;
  enabled: boolean;
  rollout_percent: number;
}

export function listAdminUsers(query: string) {
  return apiFetch<User[]>(`/admin/users?query=${encodeURIComponent(query)}`);
}

export function suspendAdminUser(userId: string, reason: string) {
  return apiFetch<User>(`/admin/users/${encodeURIComponent(userId)}/suspend`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function unsuspendAdminUser(userId: string) {
  return apiFetch<User>(`/admin/users/${encodeURIComponent(userId)}/unsuspend`, { method: "POST" });
}

export function deleteAdminUser(userId: string) {
  return apiFetch<{ user_id: string; deleted: boolean }>(`/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}

export function warnAdminUser(userId: string, reason: string) {
  return apiFetch<{ warning_id: string }>(`/admin/users/${encodeURIComponent(userId)}/warn`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function listAdminReports(status = "open") {
  return apiFetch<AdminReport[]>(`/admin/reports?status=${encodeURIComponent(status)}`);
}

export function resolveAdminReport(reportId: string, status: "resolved" | "dismissed") {
  return apiFetch<AdminReport>(`/admin/reports/${encodeURIComponent(reportId)}/resolve`, {
    method: "POST",
    body: JSON.stringify({ status }),
  });
}

export function deleteAdminMessage(messageId: string) {
  return apiFetch<{ message_id: string; deleted_at: string }>(
    `/admin/messages/${encodeURIComponent(messageId)}`,
    { method: "DELETE" },
  );
}

export function getAdminAnalytics(days = 30) {
  return apiFetch<AdminAnalytics>(`/admin/analytics?days=${days}`);
}

export function listAdminAuditLogs() {
  return apiFetch<AdminAuditLog[]>("/admin/audit-logs");
}

export function listAdminFeatureFlags() {
  return apiFetch<AdminFeatureFlag[]>("/admin/feature-flags");
}

export function updateAdminFeatureFlag(flag: AdminFeatureFlag) {
  return apiFetch<AdminFeatureFlag>("/admin/feature-flags", {
    method: "PUT",
    body: JSON.stringify(flag),
  });
}

export function requestAdminImpersonation(userId: string) {
  return apiFetch<{ request_id: string; status: string; expires_at: string }>(
    `/admin/impersonation-requests/${encodeURIComponent(userId)}`,
    { method: "POST" },
  );
}

export function getAdminImpersonationRequest(requestId: string) {
  return apiFetch<{ request_id: string; status: string; expires_at: string }>(
    `/admin/impersonation-requests/${encodeURIComponent(requestId)}`,
  );
}

export function exchangeAdminImpersonationConsent(requestId: string) {
  return apiFetch<{ started: boolean; expires_in: number; user: User }>(
    `/admin/impersonation-requests/${encodeURIComponent(requestId)}/exchange`,
    { method: "POST" },
  );
}
