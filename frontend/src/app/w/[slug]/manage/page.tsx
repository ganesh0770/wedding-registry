"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, QrCode, Trash2, Undo2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { WeddingDetail } from "@/lib/types";
import { QrInviteModal } from "@/components/QrInviteModal";

export default function ManageRegistryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [wedding, setWedding] = useState<WeddingDetail | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Kitchen & Coffee");
  const [priceHint, setPriceHint] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [description, setDescription] = useState("");

  const fetchWedding = async () => {
    const data = await apiFetch<WeddingDetail>(`/weddings/${slug}`);
    setWedding(data);
  };

  useEffect(() => {
    fetchWedding().catch(() => {});
  }, [slug]);

  const handleAddGift = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch(`/weddings/${slug}/gifts`, {
      method: "POST",
      body: JSON.stringify({
        title,
        category,
        price_hint: priceHint || null,
        image_url: imageUrl || null,
        external_url: externalUrl || null,
        description: description || null,
        sort_order: (wedding?.gifts.length ?? 0) + 1,
      }),
    });
    setTitle("");
    setPriceHint("");
    setImageUrl("");
    setExternalUrl("");
    setDescription("");
    await fetchWedding();
  };

  const handleDeleteGift = async (giftId: string) => {
    await apiFetch(`/gifts/${giftId}`, { method: "DELETE" });
    await fetchWedding();
  };

  const handleReleaseClaim = async (giftId: string) => {
    await apiFetch(`/gifts/${giftId}/unclaim`, { method: "POST" });
    await fetchWedding();
  };

  if (!wedding) {
    return <div className="p-12 text-center text-sm text-stone-500">Loading registry dashboard...</div>;
  }

  const remaining = wedding.total_gifts - wedding.claimed_gifts;

  return (
<<<<<<< HEAD
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10 sm:space-y-10">
=======
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 space-y-10">
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/dashboard" className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-stone-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Dashboard
          </Link>
<<<<<<< HEAD
          <h1 className="mt-1 break-words font-serif text-2xl text-stone-900 sm:text-3xl">{wedding.couple_names} — Management</h1>
        </div>
        <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
          <button
            onClick={() => setQrOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-medium text-white"
=======
          <h1 className="mt-1 font-serif text-3xl text-stone-900">{wedding.couple_names} — Management</h1>
        </div>
        <div className="flex gap-2.5">
          <button
            onClick={() => setQrOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-medium text-white"
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
          >
            <QrCode className="h-4 w-4" /> QR &amp; Share Link
          </button>
          <Link
            href={`/w/${wedding.slug}`}
<<<<<<< HEAD
            className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-center text-sm font-medium hover:bg-stone-100"
=======
            className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium hover:bg-stone-100"
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
          >
            View Public Page
          </Link>
        </div>
      </div>

<<<<<<< HEAD
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-3 sm:p-5">
          <p className="text-[10px] font-semibold uppercase text-stone-500 sm:text-xs">Total Gifts</p>
          <p className="mt-1 font-serif text-2xl text-stone-900 sm:text-3xl">{wedding.total_gifts}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3 sm:p-5">
          <p className="text-[10px] font-semibold uppercase text-stone-500 sm:text-xs">Claimed</p>
          <p className="mt-1 font-serif text-2xl text-emerald-700 sm:text-3xl">{wedding.claimed_gifts}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3 sm:p-5">
          <p className="text-[10px] font-semibold uppercase text-stone-500 sm:text-xs">Remaining</p>
          <p className="mt-1 font-serif text-2xl text-rose-800 sm:text-3xl">{remaining}</p>
        </div>
      </div>

      <form onSubmit={handleAddGift} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
=======
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-semibold uppercase text-stone-500">Total Gifts</p>
          <p className="mt-1 font-serif text-3xl text-stone-900">{wedding.total_gifts}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-semibold uppercase text-stone-500">Claimed</p>
          <p className="mt-1 font-serif text-3xl text-emerald-700">{wedding.claimed_gifts}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-semibold uppercase text-stone-500">Remaining</p>
          <p className="mt-1 font-serif text-3xl text-rose-800">{remaining}</p>
        </div>
      </div>

      <form onSubmit={handleAddGift} className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
        <div className="flex items-center gap-2">
          <Plus className="h-5 w-5 text-rose-800" />
          <h2 className="font-serif text-xl text-stone-900">Add Gift to Registry</h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <input
            type="text"
            required
            placeholder="Gift title *"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
          >
            <option>Kitchen &amp; Coffee</option>
            <option>Dining &amp; Entertaining</option>
            <option>Bedroom &amp; Bath</option>
            <option>Living Room</option>
            <option>Honeymoon Fund</option>
          </select>
          <input
            type="text"
            placeholder="Price hint (e.g. $250)"
            value={priceHint}
            onChange={(e) => setPriceHint(e.target.value)}
            className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
          />
          <input
            type="url"
            placeholder="Image URL (optional)"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
          />
          <input
            type="url"
            placeholder="Store / product link (optional)"
            value={externalUrl}
            onChange={(e) => setExternalUrl(e.target.value)}
            className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Short description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
          />
        </div>

        <button type="submit" className="rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-medium text-white">
          Add Item
        </button>
      </form>

      <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-600">
            <tr>
              <th className="px-4 py-3">Gift</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Status / Guest</th>
              <th className="px-4 py-3">Private Guest Email &amp; Note</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {wedding.gifts.map((g) => (
              <tr key={g.id}>
                <td className="px-4 py-3.5 font-medium text-stone-900">
                  {g.title}
                  {g.price_hint && <span className="ml-2 text-xs text-stone-400">{g.price_hint}</span>}
                </td>
                <td className="px-4 py-3.5 text-stone-600">{g.category}</td>
                <td className="px-4 py-3.5">
                  {g.is_claimed ? (
                    <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                      Claimed by {g.claimed_by_name}
                    </span>
                  ) : (
                    <span className="inline-flex rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-600">
                      Available
                    </span>
                  )}
                </td>
                <td className="px-4 py-3.5 text-xs text-stone-600">
                  {g.claimed_by_email && <div className="font-mono">{g.claimed_by_email}</div>}
                  {g.claimed_message && <div className="italic text-stone-500">&ldquo;{g.claimed_message}&rdquo;</div>}
                </td>
                <td className="px-4 py-3.5 text-right space-x-2">
                  {g.is_claimed && (
                    <button
                      onClick={() => handleReleaseClaim(g.id)}
                      title="Release claim"
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1 text-xs hover:bg-stone-100"
                    >
                      <Undo2 className="h-3.5 w-3.5" /> Release
                    </button>
                  )}
                  <button
                    onClick={() => handleDeleteGift(g.id)}
                    title="Delete gift"
                    className="inline-flex items-center rounded-lg border border-rose-200 p-1.5 text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <QrInviteModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        coupleNames={wedding.couple_names}
        weddingDate={wedding.wedding_date}
        slug={wedding.slug}
      />
    </div>
  );
}
