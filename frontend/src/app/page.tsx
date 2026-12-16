import Link from "next/link";
import { ArrowRight, CheckCircle2, QrCode, ShieldCheck, Sparkles } from "lucide-react";

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-3xl text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50/80 px-3.5 py-1 text-xs font-semibold uppercase tracking-widest text-rose-900">
          <Sparkles className="h-3.5 w-3.5" /> Thoughtful Wedding Gifting
        </span>
<<<<<<< HEAD
        <h1 className="mt-6 font-serif text-3xl tracking-tight text-stone-900 sm:text-6xl">
          One curated registry for the home you&apos;re building together.
        </h1>
        <p className="mt-6 text-base leading-relaxed text-stone-600 sm:text-lg">
=======
        <h1 className="mt-6 font-serif text-4xl tracking-tight text-stone-900 sm:text-6xl">
          One curated registry for the home you&apos;re building together.
        </h1>
        <p className="mt-6 text-lg leading-relaxed text-stone-600">
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
          Add gifts from any store, share a printable QR invite card with guests, and prevent duplicate gifts with real-time atomic reservation.
        </p>

        <div className="mt-10 flex flex-col justify-center gap-4 sm:flex-row">
          <Link
            href="/signup"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-stone-900 px-8 py-3.5 text-sm font-medium text-white shadow-sm hover:bg-stone-800 transition"
          >
            Create Your Registry <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/w/claire-and-julian"
            className="inline-flex items-center justify-center rounded-full border border-stone-300 bg-white px-8 py-3.5 text-sm font-medium text-stone-800 hover:bg-stone-100 transition"
          >
            Explore Live Demo Registry
          </Link>
        </div>
      </div>

      <div className="mt-20 grid gap-6 sm:grid-cols-3">
        <div className="rounded-2xl border border-stone-200 bg-white p-6">
          <ShieldCheck className="h-7 w-7 text-rose-800" />
          <h2 className="mt-4 font-serif text-xl text-stone-900">Zero Duplicate Gifts</h2>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">
            Concurrency-safe gift claiming guarantees that two guests clicking at the exact same second can never double-book an item.
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-6">
          <QrCode className="h-7 w-7 text-rose-800" />
          <h2 className="mt-4 font-serif text-xl text-stone-900">Printable QR Invite Cards</h2>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">
            Generate a high-resolution PNG invite card ready for printed wedding stationery or instant sharing on WhatsApp and email.
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-6">
          <CheckCircle2 className="h-7 w-7 text-rose-800" />
          <h2 className="mt-4 font-serif text-xl text-stone-900">No Guest Account Needed</h2>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">
            Guests can browse and reserve gifts in seconds without creating a password—or sign in to track all gifts they&apos;ve claimed.
          </p>
        </div>
      </div>
    </div>
  );
}
