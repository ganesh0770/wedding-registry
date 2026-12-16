import { apiFetch } from "@/lib/api";

export interface Workspace {
  workspace_id: string;
  wedding_id: string;
  couple_names: string;
  wedding_date: string | null;
  role: "owner" | "partner" | "planner";
}

export interface WorkspaceSummary {
  workspace_id: string;
  wedding_id: string;
  couple_names: string;
  wedding_date: string | null;
  open_tasks: number;
  completed_tasks: number;
  due_soon: number;
  vendor_count: number;
  budget_limit_cents: number;
  committed_cents: number;
  spent_cents: number;
  remaining_cents: number;
  categories: BudgetCategory[];
}

export interface WorkspaceTodo {
  id: string;
  workspace_id: string;
  title: string;
  description: string | null;
  assigned_to: string | null;
  assigned_to_name: string | null;
  due_date: string | null;
  status: "open" | "in_progress" | "done";
  created_at: string;
}

export interface WorkspaceMember {
  user_id: string;
  full_name: string;
  role: "owner" | "partner" | "planner";
}

export interface BudgetCategory {
  id: string;
  workspace_id?: string;
  name: string;
  budget_limit_cents: number;
  committed_cents?: number;
  spent_cents?: number;
  remaining_cents?: number;
}

export interface BudgetItem {
  id: string;
  category_id: string;
  category_name: string;
  label: string;
  amount_cents: number;
  paid_at: string | null;
  vendor_id: string | null;
  vendor_name: string | null;
  notes: string | null;
}

export interface VendorQuote {
  id: string;
  vendor_id: string;
  amount_cents: number;
  currency: string;
  status: "pending" | "accepted" | "declined";
  pdf_media_key: string | null;
  pdf_url: string | null;
  created_at: string;
}

export interface WorkspaceVendor {
  id: string;
  workspace_id: string;
  name: string;
  contact_email: string | null;
  contact_phone: string | null;
  category: string;
  website: string | null;
  notes: string | null;
  created_at: string;
  quotes: VendorQuote[];
}

export function listWorkspaces() {
  return apiFetch<Workspace[]>("/workspace/weddings");
}

export function getWorkspaceSummary(weddingId: string) {
  return apiFetch<WorkspaceSummary>(`/workspace/summary?wedding_id=${encodeURIComponent(weddingId)}`);
}

export function listWorkspaceTodos(workspaceId: string) {
  return apiFetch<WorkspaceTodo[]>(`/workspace/todos?workspace_id=${encodeURIComponent(workspaceId)}`);
}

export function listWorkspaceMembers(workspaceId: string) {
  return apiFetch<WorkspaceMember[]>(`/workspace/members?workspace_id=${encodeURIComponent(workspaceId)}`);
}

export function addWorkspaceMember(input: {
  wedding_id: string;
  user_id: string;
  role: "partner" | "planner";
}) {
  return apiFetch<{ workspace_id: string; user_id: string; role: "partner" | "planner" }>("/workspace/members", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function createWorkspaceTodo(input: {
  workspace_id: string;
  title: string;
  due_date?: string | null;
  assigned_to?: string | null;
}) {
  return apiFetch<WorkspaceTodo>("/workspace/todos", { method: "POST", body: JSON.stringify(input) });
}

export function updateWorkspaceTodo(todoId: string, input: Partial<Pick<WorkspaceTodo, "status" | "title" | "due_date">>) {
  return apiFetch<WorkspaceTodo>(`/workspace/todos/${encodeURIComponent(todoId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteWorkspaceTodo(todoId: string) {
  return apiFetch<{ id: string; deleted: boolean }>(`/workspace/todos/${encodeURIComponent(todoId)}`, {
    method: "DELETE",
  });
}

export function listBudgetCategories(workspaceId: string) {
  return apiFetch<BudgetCategory[]>(`/workspace/budget/categories?workspace_id=${encodeURIComponent(workspaceId)}`);
}

export function createBudgetCategory(input: {
  workspace_id: string;
  name: string;
  budget_limit_cents: number;
}) {
  return apiFetch<BudgetCategory>("/workspace/budget/categories", { method: "POST", body: JSON.stringify(input) });
}

export function createBudgetItem(input: {
  category_id: string;
  label: string;
  amount_cents: number;
  paid_at?: string | null;
}) {
  return apiFetch<{ id: string; category_id: string; label: string; amount_cents: number }>(
    "/workspace/budget/items",
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function updateBudgetItem(itemId: string, input: { paid_at?: string | null }) {
  return apiFetch<{ id: string; category_id: string; label: string; amount_cents: number }>(
    `/workspace/budget/items/${encodeURIComponent(itemId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
}

export function deleteBudgetItem(itemId: string) {
  return apiFetch<{ id: string; deleted: boolean }>(`/workspace/budget/items/${encodeURIComponent(itemId)}`, {
    method: "DELETE",
  });
}

export function listBudgetItems(workspaceId: string) {
  return apiFetch<BudgetItem[]>(`/workspace/budget/items?workspace_id=${encodeURIComponent(workspaceId)}`);
}

export function listWorkspaceVendors(workspaceId: string) {
  return apiFetch<WorkspaceVendor[]>(`/workspace/vendors?workspace_id=${encodeURIComponent(workspaceId)}`);
}

export function createWorkspaceVendor(input: {
  workspace_id: string;
  name: string;
  category: string;
  contact_email?: string;
  contact_phone?: string;
}) {
  return apiFetch<{ id: string; name: string; category: string }>("/workspace/vendors", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteWorkspaceVendor(vendorId: string) {
  return apiFetch<{ id: string; deleted: boolean }>(`/workspace/vendors/${encodeURIComponent(vendorId)}`, {
    method: "DELETE",
  });
}

export function createVendorQuote(vendorId: string, input: { amount_cents: number; status: VendorQuote["status"] }) {
  return apiFetch<VendorQuote>(`/workspace/vendors/${encodeURIComponent(vendorId)}/quotes`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateVendorQuote(vendorId: string, quoteId: string, input: { status: VendorQuote["status"] }) {
  return apiFetch<VendorQuote>(
    `/workspace/vendors/${encodeURIComponent(vendorId)}/quotes/${encodeURIComponent(quoteId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
}

export function inviteVendor(vendorId: string) {
  return apiFetch<{ vendor_id: string; conversation_id: string; invite_url: string; expires_in_days: number }>(
    `/workspace/vendors/${encodeURIComponent(vendorId)}/invite`,
    { method: "POST" },
  );
}

export function acceptVendorInvite(token: string, password: string) {
  return apiFetch<{ id: string; email: string; full_name: string; is_workspace_guest: boolean; conversation_id: string }>(
    "/workspace/invites/accept",
    { method: "POST", body: JSON.stringify({ token, password }) },
  );
}

export function getGuestChat() {
  return apiFetch<{ conversation_id: string }>("/workspace/guest-chat");
}

export function askWorkspacePlanner(workspaceId: string, question: string) {
  return apiFetch<{ answer: string; citations: { id: string; type: string; label: string; detail: string }[] }>(
    "/workspace/ai/plan",
    { method: "POST", body: JSON.stringify({ workspace_id: workspaceId, question }) },
  );
}
