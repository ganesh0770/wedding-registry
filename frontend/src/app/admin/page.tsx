"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError } from "@/lib/api";
import {
  AdminAnalytics,
  AdminAuditLog,
  AdminFeatureFlag,
  AdminReport,
  deleteAdminMessage,
  deleteAdminUser,
  exchangeAdminImpersonationConsent,
  getAdminAnalytics,
  getAdminImpersonationRequest,
  listAdminAuditLogs,
  listAdminFeatureFlags,
  listAdminReports,
  listAdminUsers,
  requestAdminImpersonation,
  resolveAdminReport,
  suspendAdminUser,
  unsuspendAdminUser,
  updateAdminFeatureFlag,
  warnAdminUser,
} from "@/lib/admin-api";
import { useAuth } from "@/lib/auth-context";
import { User } from "@/lib/types";

type AdminTab = "users" | "reports" | "analytics" | "audit" | "flags";

const TABS: { id: AdminTab; label: string }[] = [
  { id: "users", label: "Users" },
  { id: "reports", label: "Reports" },
  { id: "analytics", label: "Analytics" },
  { id: "audit", label: "Audit log" },
  { id: "flags", label: "Feature flags" },
];

export default function AdminPage() {
  const { user, loading: authLoading, refreshUser } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>("users");
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [users, setUsers] = useState<User[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [flags, setFlags] = useState<AdminFeatureFlag[]>([]);
  const [impersonationRequests, setImpersonationRequests] = useState<Record<string, string>>({});
  const [flagKey, setFlagKey] = useState("");
  const [flagScope, setFlagScope] = useState("global");
  const [flagRollout, setFlagRollout] = useState(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (!user.is_impersonating && (user.role === "admin" || user.role === "super_admin")) return;
  }, [authLoading, router, user]);

  const loadTab = useCallback(async () => {
    if (!user || user.is_impersonating || !["admin", "super_admin"].includes(user.role)) return;
    setLoading(true);
    setError("");
    try {
      if (tab === "users") setUsers(await listAdminUsers(submittedQuery));
      if (tab === "reports") setReports(await listAdminReports("open"));
      if (tab === "analytics") setAnalytics(await getAdminAnalytics());
      if (tab === "audit") setAuditLogs(await listAdminAuditLogs());
      if (tab === "flags") setFlags(await listAdminFeatureFlags());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load admin data.");
    } finally {
      setLoading(false);
    }
  }, [submittedQuery, tab, user]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  const runAction = async (action: () => Promise<unknown>, success: string) => {
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      await loadTab();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The admin action failed.");
    }
  };

  const searchUsers = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmittedQuery(query.trim());
  };

  const startImpersonation = async (target: User) => {
    setError("");
    setNotice("");
    try {
      const request = await requestAdminImpersonation(target.id);
      setImpersonationRequests((current) => ({ ...current, [target.id]: request.request_id }));
      setNotice(`Consent requested from ${target.full_name}. They must accept before support access starts.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not request support consent.");
    }
  };

  const checkConsentAndEnter = async (target: User) => {
    const requestId = impersonationRequests[target.id];
    if (!requestId) return;
    setError("");
    try {
      const request = await getAdminImpersonationRequest(requestId);
      if (request.status !== "consented") {
        setNotice(`Support consent is ${request.status}.`);
        return;
      }
      await exchangeAdminImpersonationConsent(requestId);
      await refreshUser();
      router.push("/chat");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the support session.");
    }
  };

  const saveFeatureFlag = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!flagKey.trim()) return;
    const flag = {
      key: flagKey.trim(),
      scope: flagScope.trim() || "global",
      enabled: true,
      rollout_percent: flagRollout,
    };
    await runAction(() => updateAdminFeatureFlag(flag), "Feature flag saved.");
    setFlagKey("");
  };

  if (authLoading || (!user && !error)) {
    return <main className="p-8 text-center text-stone-600">Loading admin access…</main>;
  }
  if (!user || user.is_impersonating || !["admin", "super_admin"].includes(user.role)) {
    return <main className="mx-auto max-w-xl p-8 text-center text-rose-900">Administrator access is required.</main>;
  }

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-rose-700">Internal tools</p>
          <h1 className="mt-1 font-serif text-3xl text-stone-900">Admin dashboard</h1>
          <p className="mt-1 text-sm text-stone-600">Signed in as {user.full_name} · {user.role}</p>
        </div>
        <button type="button" onClick={() => void loadTab()} className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-50">
          Refresh
        </button>
      </header>

      <nav className="mb-6 flex gap-2 overflow-x-auto border-b border-stone-200 pb-2" aria-label="Admin sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            aria-current={tab === item.id ? "page" : undefined}
            className={`shrink-0 rounded-lg px-3 py-2 text-sm font-semibold ${
              tab === item.id ? "bg-rose-900 text-white" : "text-stone-600 hover:bg-stone-100"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {loading && <p className="mb-4 text-sm text-stone-500">Loading…</p>}

      {tab === "users" && (
        <section>
          <form onSubmit={searchUsers} className="mb-4 flex gap-2">
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or email" className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
            <button className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white">Search</button>
          </form>
          <div className="space-y-3">
            {users.map((target) => (
              <article key={target.id} className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-stone-900">{target.full_name}</p>
                  <p className="truncate text-sm text-stone-600">{target.email}</p>
                  <p className="mt-1 text-xs text-stone-500">{target.role}{target.suspended_at ? ` · suspended: ${target.suspension_reason || "no reason"}` : ""}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {target.suspended_at ? (
                    <button type="button" onClick={() => void runAction(() => unsuspendAdminUser(target.id), "Account unsuspended.")} className="rounded-lg border px-3 py-1.5 text-xs font-semibold">Unsuspend</button>
                  ) : (
                    <button type="button" onClick={() => {
                      const reason = window.prompt("Reason for suspension:");
                      if (reason?.trim()) void runAction(() => suspendAdminUser(target.id, reason), "Account suspended.");
                    }} className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-900">Suspend</button>
                  )}
                  <button type="button" onClick={() => {
                    const reason = window.prompt("Warning message:");
                    if (reason?.trim()) void runAction(() => warnAdminUser(target.id, reason), "Warning issued.");
                  }} className="rounded-lg border px-3 py-1.5 text-xs font-semibold">Warn</button>
                  <button type="button" disabled={target.role !== "user"} onClick={() => void startImpersonation(target)} className="rounded-lg border border-sky-300 px-3 py-1.5 text-xs font-semibold text-sky-900 disabled:opacity-40">Request consent</button>
                  {impersonationRequests[target.id] && (
                    <button type="button" onClick={() => void checkConsentAndEnter(target)} className="rounded-lg bg-sky-900 px-3 py-1.5 text-xs font-semibold text-white">Check & enter</button>
                  )}
                  {user.role === "super_admin" && target.id !== user.id && (
                    <button type="button" onClick={() => {
                      if (window.confirm(`Permanently delete ${target.email}?`)) {
                        void runAction(() => deleteAdminUser(target.id), "User account deleted.");
                      }
                    }} className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-800">Delete</button>
                  )}
                </div>
              </article>
            ))}
            {!loading && users.length === 0 && <p className="py-8 text-center text-sm text-stone-500">No users found.</p>}
          </div>
        </section>
      )}

      {tab === "reports" && (
        <section className="space-y-3">
          {reports.map((report) => (
            <article key={report.id} className="rounded-xl border border-stone-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-stone-900">Reported {report.target_type} · {report.status}</p>
                  <p className="mt-1 break-all text-xs text-stone-500">Target: {report.target_id} · Reporter: {report.reporter_id || "deleted account"}</p>
                  <p className="mt-2 text-sm text-stone-700">{report.reason}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {report.target_type === "message" && (
                    <button type="button" onClick={() => void runAction(() => deleteAdminMessage(report.target_id), "Reported message deleted.")} className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-800">Delete message</button>
                  )}
                  <button type="button" onClick={() => void runAction(() => resolveAdminReport(report.id, "resolved"), "Report resolved.")} className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white">Resolve</button>
                  <button type="button" onClick={() => void runAction(() => resolveAdminReport(report.id, "dismissed"), "Report dismissed.")} className="rounded-lg border px-3 py-1.5 text-xs font-semibold">Dismiss</button>
                </div>
              </div>
            </article>
          ))}
          {!loading && reports.length === 0 && <p className="py-8 text-center text-sm text-stone-500">No open reports.</p>}
        </section>
      )}

      {tab === "analytics" && analytics && (
        <section>
          <div className="grid gap-3 sm:grid-cols-3">
            <Metric label="Daily active users" value={analytics.dau.toLocaleString()} />
            <Metric label="Monthly active users" value={analytics.mau.toLocaleString()} />
            <Metric label="Media volume (30 days)" value={`${(analytics.media_bytes / (1024 * 1024)).toFixed(1)} MB`} />
          </div>
          <h2 className="mb-2 mt-8 font-semibold text-stone-900">Messages per day</h2>
          <div className="space-y-2">
            {analytics.messages_per_day.map((day) => (
              <div key={day.date} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 text-sm">
                <span className="text-stone-600">{new Date(day.date).toLocaleDateString()}</span>
                <div className="h-3 overflow-hidden rounded-full bg-stone-100">
                  <div className="h-full rounded-full bg-rose-700" style={{ width: `${Math.min(100, day.count / Math.max(1, ...analytics.messages_per_day.map((item) => item.count)) * 100)}%` }} />
                </div>
                <span className="text-right tabular-nums text-stone-700">{day.count}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === "audit" && (
        <section className="space-y-2">
          {auditLogs.map((entry) => (
            <article key={entry.id} className="grid gap-1 rounded-lg border border-stone-200 bg-white p-3 text-sm sm:grid-cols-[12rem_1fr]">
              <time className="text-xs text-stone-500">{new Date(entry.created_at).toLocaleString()}</time>
              <div>
                <p className="font-semibold text-stone-900">{entry.action} · {entry.target_type} {entry.target_id}</p>
                <p className="text-xs text-stone-500">Actor: {entry.actor_id || "deleted account"} · {JSON.stringify(entry.metadata)}</p>
              </div>
            </article>
          ))}
          {!loading && auditLogs.length === 0 && <p className="py-8 text-center text-sm text-stone-500">No audit records yet.</p>}
        </section>
      )}

      {tab === "flags" && (
        <section>
          {user.role === "super_admin" && (
            <form onSubmit={(event) => void saveFeatureFlag(event)} className="mb-5 grid gap-2 rounded-xl border border-stone-200 bg-white p-4 sm:grid-cols-[1fr_1fr_8rem_auto]">
              <input value={flagKey} onChange={(event) => setFlagKey(event.target.value)} required maxLength={100} placeholder="Feature key" className="rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              <input value={flagScope} onChange={(event) => setFlagScope(event.target.value)} required maxLength={200} placeholder="Scope (global, user:…, workspace:…)" className="rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              <input type="number" min={0} max={100} value={flagRollout} onChange={(event) => setFlagRollout(Number(event.target.value))} aria-label="Rollout percentage" className="rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              <button className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white">Enable flag</button>
            </form>
          )}
          <div className="space-y-2">
            {flags.map((flag) => (
              <div key={`${flag.key}:${flag.scope}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 bg-white p-3 text-sm">
                <span className="font-mono">{flag.key} · {flag.scope}</span>
                <span>{flag.enabled ? "Enabled" : "Disabled"} · {flag.rollout_percent}%</span>
              </div>
            ))}
            {!loading && flags.length === 0 && <p className="py-8 text-center text-sm text-stone-500">No feature flags configured.</p>}
          </div>
        </section>
      )}
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <article className="rounded-xl border border-stone-200 bg-white p-5">
      <p className="text-sm text-stone-600">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-stone-900">{value}</p>
    </article>
  );
}
