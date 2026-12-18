"use client";

import { QrInviteModal } from "@/components/QrInviteModal";
import { ApiError, apiFetch } from "@/lib/api";
import { WeddingSummary } from "@/lib/types";
import { ExternalLink, Gift, Plus, QrCode, Settings } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

export default function DashboardPage() {
  const [weddings, setWeddings] = useState<WeddingSummary[]>([]);
  const [coupleNames, setCoupleNames] = useState("");
  const [slug, setSlug] = useState("");
  const [weddingDate, setWeddingDate] = useState("");
  const [venueNote, setVenueNote] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [eventType, setEventType] = useState("wedding");
  const [customEventName, setCustomEventName] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qrWedding, setQrWedding] = useState<WeddingSummary | null>(null);

  const loadWeddings = async () => {
    const data = await apiFetch<WeddingSummary[]>("/weddings");
    setWeddings(data);
  };

  useEffect(() => {
    loadWeddings().catch(() => { });
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch<WeddingSummary>("/weddings", {
        method: "POST",
        body: JSON.stringify({
          couple_names: coupleNames,
          slug: slug.toLowerCase().trim(),
          wedding_date: weddingDate || null,
          venue_note: venueNote || null,
          welcome_message: welcomeMessage || null,
          event_type: eventType,
          custom_event_name: eventType === "other" ? customEventName.trim() : null,
        }),
      });
      setCoupleNames("");
      setSlug("");
      setWeddingDate("");
      setVenueNote("");
      setWelcomeMessage("");
      setEventType("wedding");
      setCustomEventName("");
      await loadWeddings();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create registry.");
    }
  };


  const selectedWedding = weddings.find((w) => w.slug === selectedSlug) ?? null;

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-3xl text-stone-900">Your Wedding Registries</h1>
          <p className="text-sm text-stone-600">Manage gift lists, guest notes, and printable QR invitations.</p>
        </div>
      </div>

      {weddings.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-600">
          No registries yet. Create your first event below.
        </div>
      ) : (
        <section aria-label="Your registries" className="space-y-4">
          <div className="space-y-2">
            {weddings.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setSelectedSlug((current) => current === w.slug ? null : w.slug)}
                aria-expanded={selectedSlug === w.slug}
                className={`flex w-full flex-col gap-2 rounded-2xl border p-4 text-left transition sm:flex-row sm:items-center sm:justify-between sm:p-5 ${selectedSlug === w.slug ? "border-rose-300 bg-rose-50/40 ring-1 ring-rose-200" : "border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50/70"}`}
              >
                <span className="min-w-0">
                  <span className="block break-words font-serif text-xl text-stone-900">{w.couple_names}</span>
                  <span className="mt-1 block text-xs text-stone-500">{w.event_type ? w.event_type.replaceAll("_", " ") : "Wedding"}{w.custom_event_name ? ` · ${w.custom_event_name}` : ""} · /w/{w.slug}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3 text-sm text-stone-600">
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-rose-900 ring-1 ring-rose-100">{w.claimed_gifts} / {w.total_gifts} claimed</span>
                  <span aria-hidden="true" className="text-lg">{selectedSlug === w.slug ? "−" : "+"}</span>
                </span>
              </button>
            ))}
          </div>
          {selectedWedding && (
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-rose-800">Selected registry</p>
                  <h2 className="mt-1 font-serif text-2xl text-stone-900">{selectedWedding.couple_names}</h2>
                </div>
                <p className="text-xs text-stone-500">Choose an action</p>
              </div>
              <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <Link href={`/w/${selectedWedding.slug}/manage`} className="inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-3 text-sm font-medium text-white hover:bg-stone-800">
                  <Settings className="h-4 w-4" /> Manage
                </Link>
                <Link href={`/w/${selectedWedding.slug}/manage#gift-list`} className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-800 hover:bg-stone-50">
                  <Gift className="h-4 w-4" /> Gifts
                </Link>
                <button type="button" onClick={() => setQrWedding(selectedWedding)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-800 hover:bg-stone-50">
                  <QrCode className="h-4 w-4" /> QR Invite
                </button>
                <Link href={`/w/${selectedWedding.slug}`} className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-800 hover:bg-stone-50">
                  <ExternalLink className="h-4 w-4" /> Guest View
                </Link>
              </div>
            </div>
          )}
        </section>
      )}

      <form onSubmit={handleCreate} className="rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 space-y-4">
        <div className="flex items-center gap-2">
          <Plus className="h-5 w-5 text-rose-800" />
          <h2 className="font-serif text-2xl text-stone-900">Create a New Registry</h2>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase text-stone-700">Couple Names *</label>
            <input
              type="text"
              required
              placeholder="Elena & Marcus"
              value={coupleNames}
              onChange={(e) => {
                setCoupleNames(e.target.value);
                if (!slug) {
                  setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""));
                }
              }}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-stone-700">Custom URL Slug *</label>
            <input
              type="text"
              required
              placeholder="elena-and-marcus"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-stone-700">Event Date</label>
            <input
              type="date"
              value={weddingDate}
              onChange={(e) => setWeddingDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-stone-700">Venue / Location</label>
            <input
              type="text"
              placeholder="Villa Cimbrone, Ravello"
              value={venueNote}
              onChange={(e) => setVenueNote(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase text-stone-700">Event Type *</label>
          <select value={eventType} onChange={(e) => setEventType(e.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm">
            <option value="wedding">Wedding</option>
            <option value="reception">Reception</option>
            <option value="birthday">Birthday</option>
            <option value="engagement">Engagement</option>
            <option value="anniversary">Anniversary</option>
            <option value="baby_shower">Baby Shower</option>
            <option value="housewarming">Housewarming</option>
            <option value="graduation">Graduation</option>
            <option value="other">Other</option>
          </select>
        </div>
        {eventType === "other" && (
          <div>
            <label className="block text-xs font-semibold uppercase text-stone-700">Custom Event Name *</label>
            <input type="text" required maxLength={80} value={customEventName} onChange={(e) => setCustomEventName(e.target.value)} placeholder="e.g. Retirement Celebration" className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm" />
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold uppercase text-stone-700">Welcome Note for Guests</label>
          <textarea
            rows={3}
            value={welcomeMessage}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            placeholder="We're so grateful to celebrate with you..."
            className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
          />
        </div>

        <button type="submit" className="rounded-xl bg-stone-900 px-6 py-3 text-sm font-medium text-white hover:bg-stone-800">
          Launch Registry
        </button>
      </form>

      {qrWedding && (
        <QrInviteModal
          open={Boolean(qrWedding)}
          onClose={() => setQrWedding(null)}
          coupleNames={qrWedding.couple_names}
          weddingDate={qrWedding.wedding_date}
          slug={qrWedding.slug}
        />
      )}
    </div>
  );
}
