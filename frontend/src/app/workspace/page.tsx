"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, ReactNode, useCallback, useEffect, useState } from "react";
import { ArrowRight, CalendarDays, CheckCircle2, CircleDollarSign, ClipboardList, Sparkles, Store } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { ApiError } from "@/lib/api";
import { ChatUser, searchChatUsers } from "@/lib/chat-api";
import { addWorkspaceMember, askWorkspacePlanner, getGuestChat, getWorkspaceSummary, listWorkspaceMembers, listWorkspaces, Workspace, WorkspaceMember, WorkspaceSummary } from "@/lib/workspace-api";

const money = (cents: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(cents / 100);

export default function WorkspacePage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [summaries, setSummaries] = useState<Record<string, WorkspaceSummary>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    if (user.is_workspace_guest) {
      getGuestChat().then(({ conversation_id }) => router.replace(`/workspace/vendor-chat/${conversation_id}`))
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : "Could not open vendor chat.");
          setLoading(false);
        });
      return;
    }
    let active = true;
    listWorkspaces()
      .then(async (items) => {
        if (!active) return;
        setWorkspaces(items);
        const values = await Promise.all(items.map((item) => getWorkspaceSummary(item.wedding_id)));
        if (active) setSummaries(Object.fromEntries(values.map((summary) => [summary.wedding_id, summary])));
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof ApiError ? err.message : "Could not load planning workspaces.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [authLoading, user, router]);

  const selectedWorkspace = workspaces.find((workspace) => workspace.workspace_id === selectedWorkspaceId) ?? null;

  if (authLoading || loading) {
    return <main className="mx-auto max-w-6xl px-4 py-16 text-stone-500">Loading your workspace…</main>;
  }
  if (!user) {
    return <main className="mx-auto max-w-6xl px-4 py-16 text-stone-600">Sign in to open wedding planning.</main>;
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <header className="mb-8">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-rose-800">EverGift Planning</p>
        <h1 className="mt-2 font-serif text-4xl text-stone-900">Wedding workspace</h1>
        <p className="mt-2 text-stone-600">Keep tasks, budget, vendors, and planning conversations together.</p>
      </header>
      {error && <p role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-800">{error}</p>}
      {workspaces.length === 0 ? (
        <section className="rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
          <CalendarDays className="mx-auto h-8 w-8 text-rose-800" />
          <h2 className="mt-3 font-serif text-2xl text-stone-900">No planning workspace yet</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-stone-600">
            Create a wedding registry first. Its owner can then use this shared space to organize the planning.
          </p>
          <Link className="mt-5 inline-flex rounded-full bg-stone-900 px-5 py-2.5 text-sm font-medium text-white" href="/dashboard">
            Go to dashboard
          </Link>
        </section>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            {workspaces.map((workspace) => (
              <button
                key={workspace.workspace_id}
                type="button"
                onClick={() => setSelectedWorkspaceId((current) => current === workspace.workspace_id ? null : workspace.workspace_id)}
                aria-expanded={selectedWorkspaceId === workspace.workspace_id}
                className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-4 text-left transition sm:p-5 ${selectedWorkspaceId === workspace.workspace_id ? "border-rose-300 bg-rose-50/40 ring-1 ring-rose-200" : "border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50/70"}`}
              >
                <span className="min-w-0">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-rose-800">{workspace.role}</span>
                  <span className="mt-1 block break-words font-serif text-xl text-stone-900">{workspace.couple_names}</span>
                  {workspace.wedding_date && <span className="mt-1 block text-xs text-stone-500">{new Date(`${workspace.wedding_date}T00:00:00`).toLocaleDateString()}</span>}
                </span>
                <span className="shrink-0 text-lg text-stone-500" aria-hidden="true">{selectedWorkspaceId === workspace.workspace_id ? "−" : "+"}</span>
              </button>
            ))}
          </div>

          {selectedWorkspace && (() => {
            const workspace = selectedWorkspace;
            const summary = summaries[workspace.wedding_id];
            const query = `?workspace_id=${encodeURIComponent(workspace.workspace_id)}`;
            return (
              <article className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-rose-800">Selected planning registry</p>
                    <h2 className="mt-1 font-serif text-2xl text-stone-900">{workspace.couple_names}</h2>
                  </div>
                  <Link href={`/workspace/todos${query}`} className="inline-flex items-center gap-1 rounded-full bg-rose-900 px-4 py-2 text-sm font-medium text-white hover:bg-rose-800">
                    Open plans <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
                {summary ? (
                  <>
                    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <Metric icon={<ClipboardList className="h-4 w-4" />} label="Open tasks" value={summary.open_tasks} />
                      <Metric icon={<CheckCircle2 className="h-4 w-4" />} label="Completed" value={summary.completed_tasks} />
                      <Metric icon={<Store className="h-4 w-4" />} label="Vendors" value={summary.vendor_count} />
                      <Metric icon={<CircleDollarSign className="h-4 w-4" />} label="Remaining" value={money(summary.remaining_cents)} />
                    </div>
                    <div className="mt-5 flex flex-wrap gap-2">
                      <WorkspaceLink href={`/workspace/todos${query}`} label="Tasks" />
                      <WorkspaceLink href={`/workspace/budget${query}`} label="Budget" />
                      <WorkspaceLink href={`/workspace/vendors${query}`} label="Vendors & quotes" />
                    </div>
                    <WorkspacePlanner workspaceId={workspace.workspace_id} />
                    {workspace.role === "owner" && <WorkspaceMembers workspaceId={workspace.workspace_id} weddingId={workspace.wedding_id} />}
                  </>
                ) : <p className="mt-5 text-sm text-stone-500">Loading planning summary…</p>}
              </article>
            );
          })()}
        </div>
      )}
    </main>
  );
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string | number }) {
  return <div className="rounded-xl bg-stone-50 p-3"><div className="flex items-center gap-1.5 text-xs text-stone-500">{icon}{label}</div><p className="mt-1 font-semibold text-stone-900">{value}</p></div>;
}

function WorkspaceLink({ href, label }: { href: string; label: string }) {
  return <Link href={href} className="rounded-full border border-stone-300 px-3.5 py-2 text-sm font-medium text-stone-700 hover:border-rose-300 hover:text-rose-900">{label}</Link>;
}

function WorkspacePlanner({ workspaceId }: { workspaceId: string }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<{ answer: string; citations: { id: string; label: string; type: string }[] } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!question.trim()) return;
    setLoading(true);
    setError("");
    setAnswer(null);
    try {
      setAnswer(await askWorkspacePlanner(workspaceId, question.trim()));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The planning assistant could not answer right now.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-5 rounded-xl border border-rose-100 bg-rose-50/60 p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-rose-950"><Sparkles className="h-4 w-4" /> Planning assistant</h3>
      <form onSubmit={(event) => void submit(event)} className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={2000} placeholder="Ask about your tasks, budget, or vendors…" className="min-w-0 flex-1 rounded-lg border border-rose-200 bg-white px-3 py-2 text-sm" />
        <button disabled={loading || !question.trim()} className="rounded-lg bg-rose-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{loading ? "Thinking…" : "Ask"}</button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-rose-800">{error}</p>}
      {answer && <div className="mt-3 text-sm text-stone-700"><p className="whitespace-pre-wrap">{answer.answer}</p>{answer.citations.length > 0 && <p className="mt-2 text-xs text-stone-500">Sources: {answer.citations.map((citation) => citation.label).join(" · ")}</p>}</div>}
    </div>
  );
}

function WorkspaceMembers({ workspaceId, weddingId }: { workspaceId: string; weddingId: string }) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [results, setResults] = useState<ChatUser[]>([]);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<"partner" | "planner">("partner");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => setMembers(await listWorkspaceMembers(workspaceId)), [workspaceId]);
  useEffect(() => {
    refresh().catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not load workspace members."));
  }, [refresh]);

  const search = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (query.trim().length < 2) return;
    setLoading(true);
    setError("");
    try {
      setResults(await searchChatUsers(query.trim()));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not search for users.");
    } finally {
      setLoading(false);
    }
  };

  const add = async (member: ChatUser) => {
    setLoading(true);
    setError("");
    try {
      await addWorkspaceMember({ wedding_id: weddingId, user_id: member.id, role });
      setResults((current) => current.filter((result) => result.id !== member.id));
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add this member.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="mt-5 border-t border-stone-100 pt-4">
      <h3 className="text-sm font-semibold text-stone-800">Planning team</h3>
      <p className="mt-1 text-xs text-stone-500">{members.map((member) => `${member.full_name} (${member.role})`).join(" · ") || "No team members"}</p>
      {error && <p role="alert" className="mt-2 text-xs text-rose-800">{error}</p>}
      <form onSubmit={(event) => void search(event)} className="mt-3 flex flex-wrap gap-2">
        <input value={query} onChange={(event) => setQuery(event.target.value)} minLength={2} placeholder="Find an EverGift account…" className="min-w-[12rem] flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
        <select value={role} onChange={(event) => setRole(event.target.value as "partner" | "planner")} className="rounded-lg border border-stone-300 px-3 py-2 text-sm"><option value="partner">Partner</option><option value="planner">Planner</option></select>
        <button disabled={loading || query.trim().length < 2} className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium text-stone-700 disabled:opacity-50">{loading ? "Working…" : "Search"}</button>
      </form>
      {results.filter((result) => !members.some((member) => member.user_id === result.id)).map((result) => (
        <div key={result.id} className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-stone-50 px-3 py-2 text-sm">
          <span className="text-stone-700">{result.full_name}</span>
          <button type="button" disabled={loading} onClick={() => void add(result)} className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">Add as {role}</button>
        </div>
      ))}
    </section>
  );
}
