"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, LogOut, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function SecurityPage() {
  const { logout } = useAuth();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const changePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      await apiFetch("/profile/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setMessage("Password updated. Other active sessions have been signed out.");
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : "Could not update your password.");
    } finally {
      setBusy(false);
    }
  };

  const signOutEverywhere = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/auth/logout-all", { method: "POST" });
      await logout();
      router.replace("/login");
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : "Could not sign out of your other devices.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await logout();
    router.replace("/login");
  };

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <Link href="/profile" className="inline-flex items-center gap-1 text-sm font-medium text-stone-600 hover:text-stone-900">
        <ArrowLeft className="h-4 w-4" /> Profile
      </Link>
      <header>
        <p className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.16em] text-rose-800"><ShieldCheck className="h-4 w-4" /> Account security</p>
        <h1 className="mt-2 font-serif text-3xl text-stone-900">Security</h1>
        <p className="mt-2 text-sm text-stone-600">Manage your password and account sessions.</p>
      </header>

      {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      <section className="rounded-2xl bg-white/70 p-5 sm:p-6">
        <h2 className="font-serif text-2xl text-stone-900">Change password</h2>
        <form onSubmit={(event) => void changePassword(event)} className="mt-4 space-y-3">
          <label className="block text-sm font-medium text-stone-700">Current password
            <input type="password" required autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="mt-1 w-full rounded-xl border-0 bg-stone-100 px-3.5 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-rose-700" />
          </label>
          <label className="block text-sm font-medium text-stone-700">New password
            <input type="password" required minLength={8} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="mt-1 w-full rounded-xl border-0 bg-stone-100 px-3.5 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-rose-700" />
          </label>
          <button type="submit" disabled={busy} className="rounded-xl bg-stone-900 px-4 py-3 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-50">Update password</button>
        </form>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="font-serif text-2xl text-stone-900">Sessions</h2>
        <p className="mt-1 text-sm text-stone-600">Sign out on this device or end active sessions on other devices.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={() => void signOutEverywhere()} disabled={busy} className="rounded-xl border border-rose-300 px-4 py-3 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50">Sign out of all devices</button>
          <button type="button" onClick={() => void signOut()} disabled={busy} className="inline-flex items-center gap-2 rounded-xl border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"><LogOut className="h-4 w-4" /> Sign out</button>
        </div>
      </section>
    </main>
  );
}
