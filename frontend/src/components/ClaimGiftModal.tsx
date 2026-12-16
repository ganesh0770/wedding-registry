"use client";

import { useEffect, useState } from "react";
import { Gift, X } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { GiftItem } from "@/lib/types";

interface Props {
  gift: GiftItem | null;
  onClose: () => void;
  onClaimed: (updated: GiftItem) => void;
}

export function ClaimGiftModal({ gift, onClose, onClaimed }: Props) {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setName(user.full_name);
      setEmail(user.email);
      if (user.bio && !message) setMessage(user.bio);
    }
  }, [user, gift]);

  if (!gift) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const updated = await apiFetch<GiftItem>(`/gifts/${gift.id}/claim`, {
        method: "POST",
        body: JSON.stringify({
          claimed_by_name: name.trim(),
          claimed_by_email: email.trim() || null,
          claimed_message: message.trim() || null,
        }),
      });
      onClaimed(updated);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not claim this gift.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
<<<<<<< HEAD
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-3 backdrop-blur-xs sm:p-4">
      <div className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-stone-200 bg-[#FAF8F5] p-4 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-6">
=======
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
      <div className="relative w-full max-w-md rounded-2xl border border-stone-200 bg-[#FAF8F5] p-6 shadow-2xl">
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-1.5 text-stone-500 hover:bg-stone-200/70"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 text-rose-800">
          <Gift className="h-5 w-5" />
          <span className="text-xs font-semibold uppercase tracking-widest">Reserve Gift</span>
        </div>
        <h3 className="mt-1 font-serif text-2xl text-stone-900">{gift.title}</h3>
        {gift.price_hint && <p className="text-sm text-stone-500">Estimated value: {gift.price_hint}</p>}

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Your Name (shown on registry) *
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Maya Lin"
              className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm focus:border-stone-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Email (private to couple, optional)
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm focus:border-stone-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Wedding Blessing / Note (optional)
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Wishing you both a lifetime of love and adventure!"
              className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm focus:border-stone-900 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-stone-900 py-3 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-50"
          >
            {submitting ? "Confirming Selection..." : "Confirm Gift Selection"}
          </button>
        </form>
      </div>
    </div>
  );
}
