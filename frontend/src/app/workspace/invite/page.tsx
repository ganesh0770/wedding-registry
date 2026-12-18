"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { ApiError } from "@/lib/api";
import { acceptVendorInvite } from "@/lib/workspace-api";

export default function WorkspaceInvitePage() {
  const router = useRouter();
  const { refreshUser } = useAuth();
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token") || "");
  }, []);

  const accept = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await acceptVendorInvite(token, password);
      await refreshUser();
      router.replace(`/workspace/vendor-chat/${result.conversation_id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not accept this invitation.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-lg items-center px-4 py-10">
      <section className="w-full rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-rose-800">Vendor access</p>
        <h1 className="mt-2 font-serif text-3xl text-stone-900">Accept your invitation</h1>
        <p className="mt-2 text-sm text-stone-600">Set a password to open your private planning chat. The link expires after seven days.</p>
        {error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        <form onSubmit={(event) => void accept(event)} className="mt-5 space-y-3">
          <label className="block text-sm font-medium text-stone-700">Password
            <input type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2" />
          </label>
          <label className="block text-sm font-medium text-stone-700">Confirm password
            <input type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2" />
          </label>
          <button disabled={!token || loading} className="w-full rounded-lg bg-rose-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">{loading ? "Accepting…" : "Accept invitation"}</button>
        </form>
      </section>
    </main>
  );
}
