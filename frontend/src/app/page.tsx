// import Link from "next/link";
// import { ArrowRight, CheckCircle2, QrCode, ShieldCheck, Sparkles } from "lucide-react";

// export default function HomePage() {
//   return (
//     <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
//       <div className="mx-auto max-w-3xl text-center">
//         <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50/80 px-3.5 py-1 text-xs font-semibold uppercase tracking-widest text-rose-900">
//           <Sparkles className="h-3.5 w-3.5" /> Thoughtful Wedding Gifting
//         </span>
//         <h1 className="mt-6 font-serif text-3xl tracking-tight text-stone-900 sm:text-6xl">
//           One curated registry for the home you&apos;re building together.
//         </h1>
//         <p className="mt-6 text-base leading-relaxed text-stone-600 sm:text-lg">
//           Add gifts from any store, share a printable QR invite card with guests, and prevent duplicate gifts with real-time atomic reservation.
//         </p>

//         <div className="mt-10 flex flex-col justify-center gap-4 sm:flex-row">
//           <Link
//             href="/signup"
//             className="inline-flex items-center justify-center gap-2 rounded-full bg-stone-900 px-8 py-3.5 text-sm font-medium text-white shadow-sm hover:bg-stone-800 transition"
//           >
//             Create Your Registry <ArrowRight className="h-4 w-4" />
//           </Link>
//           <Link
//             href="/w/claire-and-julian"
//             className="inline-flex items-center justify-center rounded-full border border-stone-300 bg-white px-8 py-3.5 text-sm font-medium text-stone-800 hover:bg-stone-100 transition"
//           >
//             Explore Live Demo Registry
//           </Link>
//         </div>
//       </div>

//       <div className="mt-20 grid gap-6 sm:grid-cols-3">
//         <div className="rounded-2xl border border-stone-200 bg-white p-6">
//           <ShieldCheck className="h-7 w-7 text-rose-800" />
//           <h2 className="mt-4 font-serif text-xl text-stone-900">Zero Duplicate Gifts</h2>
//           <p className="mt-2 text-sm leading-relaxed text-stone-600">
//             Concurrency-safe gift claiming guarantees that two guests clicking at the exact same second can never double-book an item.
//           </p>
//         </div>
//         <div className="rounded-2xl border border-stone-200 bg-white p-6">
//           <QrCode className="h-7 w-7 text-rose-800" />
//           <h2 className="mt-4 font-serif text-xl text-stone-900">Printable QR Invite Cards</h2>
//           <p className="mt-2 text-sm leading-relaxed text-stone-600">
//             Generate a high-resolution PNG invite card ready for printed wedding stationery or instant sharing on WhatsApp and email.
//           </p>
//         </div>
//         <div className="rounded-2xl border border-stone-200 bg-white p-6">
//           <CheckCircle2 className="h-7 w-7 text-rose-800" />
//           <h2 className="mt-4 font-serif text-xl text-stone-900">No Guest Account Needed</h2>
//           <p className="mt-2 text-sm leading-relaxed text-stone-600">
//             Guests can browse and reserve gifts in seconds without creating a password—or sign in to track all gifts they&apos;ve claimed.
//           </p>
//         </div>
//       </div>
//     </div>
//   );
// }



import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  QrCode,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

export default function HomePage() {
  return (
    <main className="relative min-h-[calc(100dvh-4rem)] w-full overflow-x-hidden bg-[#FAF8F5]">
      {/* <div className="mx-auto flex w-full max-w-7xl flex-col px-4 pb-12 pt-10 sm:px-6 sm:pb-16 sm:pt-16 lg:px-8 lg:pt-20"> */}
<div className="flex min-h-[calc(100dvh-4rem)] w-full flex-col px-4 pb-12 pt-10 sm:px-6 sm:pb-16 sm:pt-16 lg:px-10 lg:pt-20">
        {/* HERO SECTION */}

        <section className="mx-auto w-full max-w-4xl text-center">

          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50/80 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-widest text-rose-900">
            <Sparkles className="h-3.5 w-3.5" />
            Thoughtful Wedding Gifting
          </span>

          <h1 className="mt-6 font-serif text-3xl leading-tight tracking-tight text-stone-900 sm:text-5xl sm:leading-tight lg:text-6xl">
            One curated registry for the home you're building together.
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-sm leading-relaxed text-stone-600 sm:text-base lg:text-lg">
            Add gifts from any store, share a printable QR invite card with
            guests, and prevent duplicate gifts with real-time atomic
            reservation.
          </p>

          {/* ACTION BUTTONS */}

          <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row sm:gap-4">

            <Link
              href="/signup"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-stone-900 px-8 py-3.5 text-sm font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-stone-800"
            >
              Create Your Registry
              <ArrowRight className="h-4 w-4" />
            </Link>

            <Link
              href="/w/claire-and-julian"
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-stone-300 bg-white/80 px-8 py-3.5 text-sm font-medium text-stone-800 transition hover:-translate-y-0.5 hover:bg-stone-100"
            >
              Explore Live Demo Registry
            </Link>

          </div>
        </section>

        {/* FEATURE CARDS */}

        <section className="mx-auto mt-16 grid w-full max-w-6xl grid-cols-1 gap-5 sm:mt-20 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">

          <article className="group rounded-2xl border border-stone-200 bg-white p-6 shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-md sm:p-7">
            <ShieldCheck className="h-7 w-7 text-rose-800" />

            <h2 className="mt-4 font-serif text-xl text-stone-900">
              Zero Duplicate Gifts
            </h2>

            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Concurrency-safe gift claiming guarantees that two guests
              clicking at the exact same second can never double-book an item.
            </p>
          </article>

          <article className="group rounded-2xl border border-stone-200 bg-white p-6 shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-md sm:p-7">
            <QrCode className="h-7 w-7 text-rose-800" />

            <h2 className="mt-4 font-serif text-xl text-stone-900">
              Printable QR Invite Cards
            </h2>

            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Generate a high-resolution PNG invite card ready for printed
              wedding stationery or instant sharing on WhatsApp and email.
            </p>
          </article>

          <article className="group rounded-2xl border border-stone-200 bg-white p-6 shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-md sm:col-span-2 sm:p-7 lg:col-span-1">
            <CheckCircle2 className="h-7 w-7 text-rose-800" />

            <h2 className="mt-4 font-serif text-xl text-stone-900">
              No Guest Account Needed
            </h2>

            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Guests can browse and reserve gifts in seconds without creating
              a password—or sign in to track all gifts they've claimed.
            </p>
          </article>

        </section>

        {/* FOOTER */}

        <footer className="mt-16 border-t border-stone-200 py-6 text-center sm:mt-20">
          <p className="text-xs text-stone-500">
            Made for meaningful celebrations and thoughtful gifting.
          </p>
        </footer>

      </div>
    </main>
  );
}
