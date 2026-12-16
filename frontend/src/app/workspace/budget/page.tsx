"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { ApiError } from "@/lib/api";
import { BudgetCategory, BudgetItem, createBudgetCategory, createBudgetItem, deleteBudgetItem, listBudgetCategories, listBudgetItems, updateBudgetItem } from "@/lib/workspace-api";

const money = (cents: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(cents / 100);

export default function WorkspaceBudgetPage() {
  const [workspaceId, setWorkspaceId] = useState("");
  const [categories, setCategories] = useState<BudgetCategory[]>([]);
  const [items, setItems] = useState<BudgetItem[]>([]);
  const [categoryName, setCategoryName] = useState("");
  const [categoryLimit, setCategoryLimit] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [itemLabel, setItemLabel] = useState("");
  const [itemAmount, setItemAmount] = useState("");
  const [paid, setPaid] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async (id: string) => {
    const [categoryRows, itemRows] = await Promise.all([listBudgetCategories(id), listBudgetItems(id)]);
    setCategories(categoryRows);
    setItems(itemRows);
    setSelectedCategory((current) => current || categoryRows[0]?.id || "");
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("workspace_id") || "";
    setWorkspaceId(id);
    if (!id) {
      setLoading(false);
      setError("Choose a planning workspace first.");
      return;
    }
    refresh(id).catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not load the budget."))
      .finally(() => setLoading(false));
  }, [refresh]);

  const addCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await createBudgetCategory({
        workspace_id: workspaceId,
        name: categoryName.trim(),
        budget_limit_cents: Math.round(Number(categoryLimit || 0) * 100),
      });
      setCategoryName("");
      setCategoryLimit("");
      await refresh(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add this budget category.");
    }
  };

  const addItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCategory) return;
    try {
      await createBudgetItem({
        category_id: selectedCategory,
        label: itemLabel.trim(),
        amount_cents: Math.round(Number(itemAmount) * 100),
        paid_at: paid ? new Date().toISOString() : null,
      });
      setItemLabel("");
      setItemAmount("");
      setPaid(false);
      await refresh(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add this budget item.");
    }
  };

  const togglePaid = async (item: BudgetItem) => {
    try {
      await updateBudgetItem(item.id, { paid_at: item.paid_at ? null : new Date().toISOString() });
      await refresh(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update this budget item.");
    }
  };

  const removeItem = async (item: BudgetItem) => {
    try {
      await deleteBudgetItem(item.id);
      await refresh(workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete this budget item.");
    }
  };

  const totals = categories.reduce((result, category) => ({
    budget: result.budget + category.budget_limit_cents,
    spent: result.spent + (category.spent_cents || 0),
    committed: result.committed + (category.committed_cents || 0),
  }), { budget: 0, spent: 0, committed: 0 });

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <Link href="/workspace" className="inline-flex items-center gap-1 text-sm font-medium text-stone-600 hover:text-rose-900"><ArrowLeft className="h-4 w-4" /> Workspaces</Link>
      <header className="mb-7 mt-4"><p className="text-sm font-semibold uppercase tracking-[0.18em] text-rose-800">Shared planning</p><h1 className="mt-1 font-serif text-4xl text-stone-900">Budget</h1></header>
      {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {loading ? <p className="text-stone-500">Loading budget…</p> : <>
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <Summary label="Total budget" value={money(totals.budget)} />
          <Summary label="Committed" value={money(totals.committed)} />
          <Summary label="Paid" value={money(totals.spent)} />
        </div>
        <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <section className="space-y-4">
            <form onSubmit={(event) => void addCategory(event)} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <h2 className="font-serif text-xl text-stone-900">Budget category</h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
                <input value={categoryName} onChange={(event) => setCategoryName(event.target.value)} required maxLength={100} placeholder="Venue, catering…" className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                <input value={categoryLimit} onChange={(event) => setCategoryLimit(event.target.value)} type="number" min="0" step="0.01" placeholder="Limit ($)" className="rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                <button className="rounded-lg bg-stone-900 px-3 py-2 text-sm font-medium text-white">Add</button>
              </div>
            </form>
            <form onSubmit={(event) => void addItem(event)} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <h2 className="font-serif text-xl text-stone-900">Expense or quote</h2>
              <div className="mt-3 space-y-2">
                <select value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)} required className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm">
                  <option value="">Select category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
                <input value={itemLabel} onChange={(event) => setItemLabel(event.target.value)} required maxLength={180} placeholder="Expense name" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                <input value={itemAmount} onChange={(event) => setItemAmount(event.target.value)} type="number" min="0" step="0.01" required placeholder="Amount ($)" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                <label className="flex items-center gap-2 text-sm text-stone-600"><input checked={paid} onChange={(event) => setPaid(event.target.checked)} type="checkbox" className="accent-rose-800" /> Mark as paid</label>
                <button disabled={!categories.length} className="w-full rounded-lg bg-rose-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">Add budget item</button>
              </div>
            </form>
          </section>
          <section className="space-y-4">
            {categories.map((category) => {
              const percent = category.budget_limit_cents ? Math.min(100, (category.spent_cents || 0) / category.budget_limit_cents * 100) : 0;
              return <article key={category.id} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <div className="flex justify-between gap-3"><h2 className="font-semibold text-stone-900">{category.name}</h2><span className="text-sm text-stone-600">{money(category.spent_cents || 0)} / {money(category.budget_limit_cents)}</span></div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-rose-800" style={{ width: `${percent}%` }} /></div>
                <p className="mt-1 text-xs text-stone-500">Committed {money(category.committed_cents || 0)} · Paid {money(category.spent_cents || 0)}</p>
                <ul className="mt-3 divide-y divide-stone-100">
                  {items.filter((item) => item.category_id === category.id).map((item) => <li key={item.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0 flex-1 text-stone-700">{item.label}</span>
                    <span className="shrink-0 font-medium text-stone-900">{money(item.amount_cents)}</span>
                    <button type="button" onClick={() => void togglePaid(item)} className={`shrink-0 rounded-full px-2 py-1 text-xs ${item.paid_at ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>{item.paid_at ? "Paid" : "Mark paid"}</button>
                    <button type="button" onClick={() => void removeItem(item)} aria-label={`Delete ${item.label}`} className="shrink-0 rounded-lg px-2 py-1 text-xs text-stone-400 hover:bg-rose-50 hover:text-rose-800">Remove</button>
                  </li>)}
                </ul>
              </article>;
            })}
            {!categories.length && <p className="rounded-2xl border border-dashed border-stone-300 p-6 text-sm text-stone-500">Add a category to start planning your budget.</p>}
          </section>
        </div>
      </>}
    </main>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-stone-200 bg-white p-4"><p className="text-xs text-stone-500">{label}</p><p className="mt-1 text-xl font-semibold text-stone-900">{value}</p></div>;
}
