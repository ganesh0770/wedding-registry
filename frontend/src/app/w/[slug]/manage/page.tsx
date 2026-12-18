"use client";

import { QrInviteModal } from "@/components/QrInviteModal";
import { apiFetch } from "@/lib/api";
import { WeddingDetail } from "@/lib/types";
import { uploadRegistryGiftImage } from "@/lib/upload-public-image";
import { ArrowLeft, Image as ImageIcon, Plus, QrCode, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";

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

  // Local photo upload state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const fetchWedding = async () => {
    const data = await apiFetch<WeddingDetail>(`/weddings/${slug}`);
    setWedding(data);
  };

  useEffect(() => {
    fetchWedding().catch(() => { });
  }, [slug]);

  // Revoke preview URL on change or unmount to avoid memory leaks
  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadError(null);
    setImageUrl("");

    if (!file.type.startsWith("image/")) {
      setUploadError("Please select an image file.");
      return;
    }
    const MAX_MB = 10;
    if (file.size > MAX_MB * 1024 * 1024) {
      setUploadError(`Image must be under ${MAX_MB} MB.`);
      return;
    }

    // Show local preview immediately
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoPreview(URL.createObjectURL(file));

    // Upload to R2 immediately so imageUrl is ready for submit
    setUploading(true);
    try {
      const publicUrl = await uploadRegistryGiftImage(slug, file);
      setImageUrl(publicUrl);
    } catch (err) {
      console.error("Upload failed", err);
      setUploadError(err instanceof Error ? err.message : "Upload failed. Please try again.");
      setImageUrl("");
    } finally {
      setUploading(false);
    }
  };

  const clearPhoto = () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoPreview(null);
    setImageUrl("");
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleAddGift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading || uploadError) return;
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
    clearPhoto();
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
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10 sm:space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/dashboard" className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-stone-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Dashboard
          </Link>
          <h1 className="mt-1 break-words font-serif text-2xl text-stone-900 sm:text-3xl">{wedding.couple_names} — Management</h1>
        </div>
        <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
          <button
            onClick={() => setQrOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-medium text-white"
          >
            <QrCode className="h-4 w-4" /> QR &amp; Share Link
          </button>
          <Link
            href={`/w/${wedding.slug}`}
            className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-center text-sm font-medium hover:bg-stone-100"
          >
            View Public Page
          </Link>
        </div>
      </div>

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
            <option>Other</option>
          </select>
          <input
            type="text"
            placeholder="Price hint (e.g. 250)"
            value={priceHint}
            onChange={(e) => setPriceHint(e.target.value)}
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

        {/* Local photo upload */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600">
            Gift photo
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePhotoSelect}
          />

          {photoPreview ? (
            <div className="relative mt-2 overflow-hidden rounded-2xl border border-stone-200 bg-stone-50">
              <img
                src={photoPreview}
                alt="Selected gift"
                className="h-48 w-full object-cover"
              />
              <button
                type="button"
                onClick={clearPhoto}
                aria-label="Remove photo"
                className="absolute right-2 top-2 rounded-full bg-white/90 p-1.5 text-stone-700 shadow-sm hover:bg-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              {uploading && (
                <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-medium text-stone-700">
                  Uploading…
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50/60 px-4 py-6 text-sm font-medium text-stone-700 transition-colors hover:border-rose-300 hover:bg-rose-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60 disabled:opacity-50"
            >
              <ImageIcon className="h-5 w-5 text-stone-400" />
              <span>Upload a photo</span>
              <span className="text-xs font-normal text-stone-500">PNG, JPG · up to 10 MB</span>
            </button>
          )}

          {uploadError && (
            <p className="mt-2 text-xs text-rose-700">{uploadError}</p>
          )}
          {!uploadError && imageUrl && !uploading && (
            <p className="mt-2 text-xs text-emerald-700">Photo uploaded ✓</p>
          )}
        </div>

        <button
          type="submit"
          disabled={uploading || Boolean(uploadError)}
          className="rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {uploading ? "Uploading photo…" : uploadError ? "Fix photo upload to continue" : "Add Item"}
        </button>
      </form>

      <div id="gift-list" className="scroll-mt-24 overflow-x-auto rounded-2xl border border-stone-200 bg-white">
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
