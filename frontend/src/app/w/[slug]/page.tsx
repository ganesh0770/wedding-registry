"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Calendar, CheckCircle2, ExternalLink, MapPin, QrCode, Search, Settings } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { GiftItem, WeddingDetail } from "@/lib/types";
import { ClaimGiftModal } from "@/components/ClaimGiftModal";
import { QrInviteModal } from "@/components/QrInviteModal";

export default function PublicRegistryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [wedding, setWedding] = useState<WeddingDetail | null>(null);
  const [notFound, setNotFound] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState("All");
  const [statusFilter, setStatusFilter] = useState<"All" | "Available" | "Claimed">("All");
  const [search, setSearch] = useState("");

  const [claimingGift, setClaimingGift] = useState<GiftItem | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    apiFetch<WeddingDetail>(`/weddings/${slug}`)
      .then(setWedding)
      .catch(() => setNotFound(true));
  }, [slug]);

  const categories = useMemo(() => {
    if (!wedding) return ["All"];
    const unique = Array.from(new Set(wedding.gifts.map((g) => g.category)));
    return ["All", ...unique];
  }, [wedding]);

  const filteredGifts = useMemo(() => {
    if (!wedding) return [];
    return wedding.gifts.filter((g) => {
      if (selectedCategory !== "All" && g.category !== selectedCategory) return false;
      if (statusFilter === "Available" && g.is_claimed) return false;
      if (statusFilter === "Claimed" && !g.is_claimed) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${g.title} ${g.description || ""} ${g.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [wedding, selectedCategory, statusFilter, search]);

  const handleGiftClaimed = (updated: GiftItem) => {
    setWedding((prev) =>
      prev
        ? {
            ...prev,
            claimed_gifts: prev.claimed_gifts + 1,
            gifts: prev.gifts.map((g) => (g.id === updated.id ? updated : g)),
          }
        : null
    );
  };

  if (notFound) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="font-serif text-3xl text-stone-900">Registry Not Found</h1>
        <p className="mt-2 text-sm text-stone-600">Please double-check the invitation link or QR code.</p>
      </div>
    );
  }

  if (!wedding) {
    return <div className="p-16 text-center text-sm text-stone-500">Loading wedding registry...</div>;
  }

  return (
    <div className="pb-20">
      <section className="border-b border-stone-200 bg-gradient-to-b from-[#F4EDE4] to-[#FAF8F5] px-4 py-14 text-center sm:px-6">
        <div className="mx-auto max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-rose-800">Wedding Registry</p>
          <h1 className="mt-3 break-words font-serif text-3xl tracking-tight text-stone-900 sm:text-6xl">
            {wedding.couple_names}
          </h1>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-4 text-sm text-stone-600">
            {wedding.wedding_date && (
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-rose-800" /> {wedding.wedding_date}
              </span>
            )}
            {wedding.venue_note && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-rose-800" /> {wedding.venue_note}
              </span>
            )}
          </div>

          {wedding.welcome_message && (
            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-stone-700">
              {wedding.welcome_message}
            </p>
          )}

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            {!wedding.is_owner && (
              <>
                <Link
                  href={`/login?next=${encodeURIComponent(`/w/${slug}`)}`}
                  className="inline-flex items-center gap-2 rounded-full border border-rose-300 bg-white px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-rose-900 hover:bg-rose-50"
                >
                  Sign in to track your gifts
                </Link>
                <Link
                  href={`/signup?next=${encodeURIComponent(`/w/${slug}`)}`}
                  className="text-xs font-medium text-stone-600 underline underline-offset-4 hover:text-stone-900"
                >
                  Create an account
                </Link>
              </>
            )}
            <button
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-stone-800 hover:bg-stone-100"
            >
              <QrCode className="h-4 w-4 text-rose-800" /> Share / QR Invite
            </button>
            {wedding.is_owner && (
              <Link
                href={`/w/${wedding.slug}/manage`}
                className="inline-flex items-center gap-2 rounded-full bg-stone-900 px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-white hover:bg-stone-800"
              >
                <Settings className="h-4 w-4" /> Manage Registry
              </Link>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  selectedCategory === cat
                    ? "bg-stone-900 text-white"
                    : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "All" | "Available" | "Claimed")}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-medium sm:w-auto"
            >
              <option value="All">All ({wedding.total_gifts})</option>
              <option value="Available">Available ({wedding.total_gifts - wedding.claimed_gifts})</option>
              <option value="Claimed">Claimed ({wedding.claimed_gifts})</option>
            </select>

            <div className="relative w-full sm:w-auto">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-stone-400" />
              <input
                type="text"
                placeholder="Search gifts..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-stone-300 py-1.5 pl-8 pr-3 text-xs focus:border-stone-900 focus:outline-none sm:w-48"
              />
            </div>
          </div>
        </div>

        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {filteredGifts.map((gift) => (
            <article
              key={gift.id}
              className={`flex flex-col overflow-hidden rounded-2xl border transition ${
                gift.is_claimed
                  ? "border-stone-200/80 bg-stone-50/70 opacity-90"
                  : "border-stone-200 bg-white shadow-xs hover:shadow-md"
              }`}
            >
              <div className="relative aspect-[4/3] w-full bg-stone-100">
                <div className="flex h-full items-center justify-center font-serif text-lg italic text-stone-400">
                  {gift.category}
                </div>
                {gift.image_url && (
                  <img
                    src={gift.image_url}
                    alt={gift.title}
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover"
                    onError={(event) => event.currentTarget.remove()}
                  />
                )}
                {gift.price_hint && (
                  <span className="absolute bottom-3 left-3 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-stone-900 shadow-xs">
                    {gift.price_hint}
                  </span>
                )}
              </div>

              <div className="flex flex-1 flex-col p-5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-800">
                  {gift.category}
                </span>
                <h2 className="mt-1 font-serif text-xl text-stone-900">{gift.title}</h2>
                {gift.description && (
                  <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-stone-600">{gift.description}</p>
                )}

                <div className="mt-auto pt-5">
                  {gift.is_claimed ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                        <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                        Claimed by {gift.claimed_by_name}
                      </div>
                      {gift.claimed_message && (
                        <p className="mt-1 text-xs italic text-emerald-800">&ldquo;{gift.claimed_message}&rdquo;</p>
                      )}
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        onClick={() => setClaimingGift(gift)}
                        className="flex-1 rounded-xl bg-stone-900 py-2.5 text-xs font-semibold uppercase tracking-wider text-white hover:bg-stone-800 transition"
                      >
                        Select This Gift
                      </button>
                      {gift.external_url && (
                        <a
                          href={gift.external_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="View in store"
                          className="inline-flex items-center justify-center rounded-xl border border-stone-300 px-3 text-stone-700 hover:bg-stone-100"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>

      <ClaimGiftModal
        gift={claimingGift}
        onClose={() => setClaimingGift(null)}
        onClaimed={handleGiftClaimed}
      />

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
