"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowLeft, Check, Circle, Trash2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import { createWorkspaceTodo, deleteWorkspaceTodo, listWorkspaceMembers, listWorkspaceTodos, WorkspaceMember, WorkspaceTodo, updateWorkspaceTodo } from "@/lib/workspace-api";

export default function WorkspaceTodosPage() {
  const [workspaceId, setWorkspaceId] = useState("");
  const [todos, setTodos] = useState<WorkspaceTodo[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadTodos = useCallback(async (id: string) => {
    const [todoRows, memberRows] = await Promise.all([listWorkspaceTodos(id), listWorkspaceMembers(id)]);
    setTodos(todoRows);
    setMembers(memberRows);
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("workspace_id") || "";
    setWorkspaceId(id);
    if (!id) {
      setLoading(false);
      setError("Choose a planning workspace first.");
      return;
    }
    loadTodos(id).catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not load tasks."))
      .finally(() => setLoading(false));
  }, [loadTodos]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!workspaceId || !title.trim()) return;
    setSaving(true);
    setError("");
    try {
      await createWorkspaceTodo({
        workspace_id: workspaceId,
        title: title.trim(),
        due_date: dueDate ? new Date(dueDate).toISOString() : null,
        assigned_to: assignedTo || null,
      });
      setTitle("");
      setDueDate("");
      setAssignedTo("");
      await loadTodos(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create this task.");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (todo: WorkspaceTodo) => {
    try {
      await updateWorkspaceTodo(todo.id, { status: todo.status === "done" ? "open" : "done" });
      await loadTodos(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update this task.");
    }
  };

  const remove = async (todo: WorkspaceTodo) => {
    try {
      await deleteWorkspaceTodo(todo.id);
      await loadTodos(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete this task.");
    }
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Link href="/workspace" className="inline-flex items-center gap-1 text-sm font-medium text-stone-600 hover:text-rose-900"><ArrowLeft className="h-4 w-4" /> Workspaces</Link>
      <header className="mb-7 mt-4">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-rose-800">Shared planning</p>
        <h1 className="mt-1 font-serif text-4xl text-stone-900">Tasks</h1>
      </header>
      {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {workspaceId && <form onSubmit={submit} className="mb-6 grid gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:grid-cols-[1fr_auto_auto_auto]">
        <input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={180} placeholder="Add a planning task…" className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
        <select aria-label="Assign task to" value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)} className="rounded-lg border border-stone-300 px-3 py-2 text-sm">
          <option value="">Unassigned</option>{members.map((member) => <option key={member.user_id} value={member.user_id}>{member.full_name}</option>)}
        </select>
        <input aria-label="Task due date" type="datetime-local" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className="rounded-lg border border-stone-300 px-3 py-2 text-sm" />
        <button disabled={saving} className="rounded-lg bg-rose-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{saving ? "Adding…" : "Add task"}</button>
      </form>}
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        {loading ? <p className="p-6 text-sm text-stone-500">Loading tasks…</p> : todos.length === 0 ? (
          <p className="p-6 text-sm text-stone-500">No tasks yet. Add the first planning task above.</p>
        ) : todos.map((todo) => (
          <article key={todo.id} className="flex items-start gap-3 border-b border-stone-100 p-4 last:border-b-0">
            <button type="button" onClick={() => void toggle(todo)} aria-label={todo.status === "done" ? "Reopen task" : "Complete task"} className="mt-0.5 shrink-0 text-rose-800">
              {todo.status === "done" ? <Check className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
            </button>
            <div className="min-w-0 flex-1">
              <p className={`font-medium ${todo.status === "done" ? "text-stone-400 line-through" : "text-stone-900"}`}>{todo.title}</p>
              <p className="mt-1 text-xs text-stone-500">
                {todo.status.replace("_", " ")}
                {todo.due_date ? ` · Due ${new Date(todo.due_date).toLocaleString()}` : ""}
                {todo.assigned_to_name ? ` · ${todo.assigned_to_name}` : ""}
              </p>
            </div>
            <button type="button" onClick={() => void remove(todo)} aria-label={`Delete ${todo.title}`} className="rounded-lg p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-800"><Trash2 className="h-4 w-4" /></button>
          </article>
        ))}
      </section>
    </main>
  );
}
