"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowLeft, Copy, ExternalLink, Trash2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import {
  createVendorQuote,
  createWorkspaceVendor,
  deleteWorkspaceVendor,
  inviteVendor,
  listWorkspaceVendors,
  updateVendorQuote,
  WorkspaceVendor,
} from "@/lib/workspace-api";

const money = (cents: number, currency: string) => {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
};

export default function WorkspaceVendorsPage() {
  const [workspaceId, setWorkspaceId] = useState("");
  const [vendors, setVendors] = useState<WorkspaceVendor[]>([]);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [inviteLinks, setInviteLinks] = useState<Record<string, string>>({});

  const refresh = useCallback(async (id: string) => setVendors(await listWorkspaceVendors(id)), []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("workspace_id") || "";
    setWorkspaceId(id);
    if (!id) {
      setLoading(false);
      setError("Choose a planning workspace first.");
      return;
    }
    refresh(id).catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not load vendors."))
      .finally(() => setLoading(false));
  }, [refresh]);

  const addVendor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await createWorkspaceVendor({
        workspace_id: workspaceId,
        name: name.trim(),
        category: category.trim(),
        contact_email: email.trim() || undefined,
      });
      setName("");
      setCategory("");
      setEmail("");
      await refresh(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add this vendor.");
    }
  };

  const addQuote = async (vendorId: string, input: HTMLInputElement) => {
    if (!input.value || Number(input.value) < 0) return;
    try {
      await createVendorQuote(vendorId, { amount_cents: Math.round(Number(input.value) * 100), status: "pending" });
      input.value = "";
      await refresh(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add this quote.");
    }
  };

  const createInvite = async (vendorId: string) => {
    setError("");
    try {
      const invite = await inviteVendor(vendorId);
      setInviteLinks((current) => ({ ...current, [vendorId]: invite.invite_url }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create a vendor invitation.");
    }
  };

  const removeVendor = async (vendorId: string) => {
    try {
      await deleteWorkspaceVendor(vendorId);
      await refresh(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove this vendor.");
    }
  };

  const setQuoteStatus = async (vendorId: string, quoteId: string, status: "pending" | "accepted" | "declined") => {
    try {
      await updateVendorQuote(vendorId, quoteId, { status });
      await refresh(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update this quote.");
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <Link href="/workspace" className="inline-flex items-center gap-1 text-sm font-medium text-stone-600 hover:text-rose-900"><ArrowLeft className="h-4 w-4" /> Workspaces</Link>
      <header className="mb-7 mt-4"><p className="text-sm font-semibold uppercase tracking-[0.18em] text-rose-800">Shared planning</p><h1 className="mt-1 font-serif text-4xl text-stone-900">Vendors & quotes</h1></header>
      {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {workspaceId && <form onSubmit={(event) => void addVendor(event)} className="mb-6 grid gap-2 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:grid-cols-[1fr_1fr_1.2fr_auto]">
        <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={160} placeholder="Vendor name" className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
        <input value={category} onChange={(event) => setCategory(event.target.value)} required maxLength={80} placeholder="Category" className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
        <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" placeholder="Contact email (for invite)" className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
        <button className="rounded-lg bg-rose-900 px-4 py-2 text-sm font-medium text-white">Add vendor</button>
      </form>}
      {loading ? <p className="text-stone-500">Loading vendors…</p> : vendors.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-stone-300 p-7 text-sm text-stone-500">Your vendor list is empty. Add a vendor to track quotes and coordinate privately.</p>
      ) : <div className="space-y-4">
        {vendors.map((vendor) => <article key={vendor.id} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="font-serif text-2xl text-stone-900">{vendor.name}</h2><p className="mt-1 text-sm text-stone-500">{vendor.category}{vendor.contact_email ? ` · ${vendor.contact_email}` : ""}{vendor.contact_phone ? ` · ${vendor.contact_phone}` : ""}</p></div>
            <div className="flex flex-wrap gap-2">
              {vendor.contact_email && <button type="button" onClick={() => void createInvite(vendor.id)} className="rounded-full border border-rose-300 px-3 py-1.5 text-sm font-medium text-rose-900 hover:bg-rose-50">Create chat invitation</button>}
              <button type="button" onClick={() => void removeVendor(vendor.id)} aria-label={`Delete ${vendor.name}`} className="rounded-full p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-800"><Trash2 className="h-4 w-4" /></button>
            </div>
          </div>
          {inviteLinks[vendor.id] && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 p-3 text-sm">
            <span className="min-w-0 flex-1 break-all text-stone-700">{inviteLinks[vendor.id]}</span>
            <button type="button" onClick={() => void navigator.clipboard.writeText(inviteLinks[vendor.id]).catch(() => setError("Could not copy the invitation link; select and copy it manually."))} aria-label="Copy invitation link" className="rounded-lg border border-stone-300 p-2 text-stone-700 hover:bg-white"><Copy className="h-4 w-4" /></button>
            <a href={inviteLinks[vendor.id]} target="_blank" rel="noreferrer" aria-label="Open invitation link" className="rounded-lg border border-stone-300 p-2 text-stone-700 hover:bg-white"><ExternalLink className="h-4 w-4" /></a>
          </div>}
          <div className="mt-4 border-t border-stone-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-sm font-semibold text-stone-800">Quotes</h3><div className="flex gap-2">
              <input aria-label={`Quote amount for ${vendor.name}`} type="number" min="0" step="0.01" placeholder="Amount ($)" className="w-32 rounded-lg border border-stone-300 px-3 py-1.5 text-sm" id={`quote-${vendor.id}`} />
              <button type="button" onClick={() => {
                const input = document.getElementById(`quote-${vendor.id}`);
                if (input instanceof HTMLInputElement) void addQuote(vendor.id, input);
              }} className="rounded-lg bg-stone-900 px-3 py-1.5 text-sm font-medium text-white">Add quote</button>
            </div></div>
            {vendor.quotes.length ? <ul className="mt-2 divide-y divide-stone-100">{vendor.quotes.map((quote) => <li key={quote.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span>{money(quote.amount_cents, quote.currency)}</span><select aria-label={`Quote status for ${vendor.name}`} value={quote.status} onChange={(event) => void setQuoteStatus(vendor.id, quote.id, event.target.value as "pending" | "accepted" | "declined")} className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs capitalize text-stone-600"><option value="pending">Pending</option><option value="accepted">Accepted</option><option value="declined">Declined</option></select></li>)}</ul> : <p className="mt-2 text-sm text-stone-500">No quotes recorded.</p>}
          </div>
        </article>)}
      </div>}
    </main>
  );
}
