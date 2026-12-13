// "use client";

// import { QrInviteModal } from "@/components/QrInviteModal";
// import { ApiError, apiFetch } from "@/lib/api";
// import { WeddingSummary } from "@/lib/types";
// import { ExternalLink, Plus, QrCode, Settings } from "lucide-react";
// import Link from "next/link";
// import { useEffect, useState } from "react";

// export default function DashboardPage() {
//   const [weddings, setWeddings] = useState<WeddingSummary[]>([]);
//   const [coupleNames, setCoupleNames] = useState("");
//   const [slug, setSlug] = useState("");
//   const [weddingDate, setWeddingDate] = useState("");
//   const [venueNote, setVenueNote] = useState("");
//   const [welcomeMessage, setWelcomeMessage] = useState("");
//   const [error, setError] = useState<string | null>(null);
//   const [qrWedding, setQrWedding] = useState<WeddingSummary | null>(null);

//   const loadWeddings = async () => {
//     const data = await apiFetch<WeddingSummary[]>("/weddings");
//     setWeddings(data);
//   };

//   useEffect(() => {
//     loadWeddings().catch(() => { });
//   }, []);

//   const handleCreate = async (e: React.FormEvent) => {
//     e.preventDefault();
//     setError(null);
//     try {
//       await apiFetch<WeddingSummary>("/weddings", {
//         method: "POST",
//         body: JSON.stringify({
//           couple_names: coupleNames,
//           slug: slug.toLowerCase().trim(),
//           wedding_date: weddingDate || null,
//           venue_note: venueNote || null,
//           welcome_message: welcomeMessage || null,
//         }),
//       });
//       setCoupleNames("");
//       setSlug("");
//       setWeddingDate("");
//       setVenueNote("");
//       setWelcomeMessage("");
//       await loadWeddings();
//     } catch (err) {
//       setError(err instanceof ApiError ? err.message : "Could not create registry.");
//     }
//   };


//   return (
//     <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 space-y-12">
//       <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
//         <div>
//           <h1 className="font-serif text-3xl text-stone-900">Your Wedding Registries</h1>
//           <p className="text-sm text-stone-600">Manage gift lists, guest notes, and printable QR invitations.</p>
//         </div>
//       </div>

//       <div className="grid gap-6 md:grid-cols-2">
//         {weddings.map((w) => (
//           <div key={w.id} className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
//             <div className="flex items-start justify-between">
//               <div>
//                 <h2 className="font-serif text-2xl text-stone-900">{w.couple_names}</h2>
//                 <p className="text-xs font-mono text-stone-500">/w/{w.slug}</p>
//               </div>
//               <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-900">
//                 {w.claimed_gifts} / {w.total_gifts} Claimed
//               </span>
//             </div>

//             {w.wedding_date && <p className="mt-3 text-sm text-stone-600">Date: {w.wedding_date}</p>}
//             {w.venue_note && <p className="text-sm text-stone-500">{w.venue_note}</p>}

//             <div className="mt-6 flex flex-wrap gap-2.5">
//               <Link
//                 href={`/w/${w.slug}/manage`}
//                 className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800"
//               >
//                 <Settings className="h-3.5 w-3.5" /> Manage Gifts
//               </Link>
//               <button
//                 onClick={() => setQrWedding(w)}
//                 className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2 text-xs font-medium hover:bg-stone-100"
//               >
//                 <QrCode className="h-3.5 w-3.5" /> QR Invite
//               </button>
//               <Link
//                 href={`/w/${w.slug}`}
//                 className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2 text-xs font-medium hover:bg-stone-100"
//               >
//                 <ExternalLink className="h-3.5 w-3.5" /> Guest View
//               </Link>
//             </div>
//           </div>
//         ))}
//       </div>

//       <form onSubmit={handleCreate} className="rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 space-y-4">
//         <div className="flex items-center gap-2">
//           <Plus className="h-5 w-5 text-rose-800" />
//           <h2 className="font-serif text-2xl text-stone-900">Create a New Registry</h2>
//         </div>

//         {error && (
//           <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
//             {error}
//           </div>
//         )}

//         <div className="grid gap-4 sm:grid-cols-2">
//           <div>
//             <label className="block text-xs font-semibold uppercase text-stone-700">Couple Names *</label>
//             <input
//               type="text"
//               required
//               placeholder="Elena & Marcus"
//               value={coupleNames}
//               onChange={(e) => {
//                 setCoupleNames(e.target.value);
//                 if (!slug) {
//                   setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""));
//                 }
//               }}
//               className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
//             />
//           </div>
//           <div>
//             <label className="block text-xs font-semibold uppercase text-stone-700">Custom URL Slug *</label>
//             <input
//               type="text"
//               required
//               placeholder="elena-and-marcus"
//               value={slug}
//               onChange={(e) => setSlug(e.target.value)}
//               className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm font-mono"
//             />
//           </div>
//           <div>
//             <label className="block text-xs font-semibold uppercase text-stone-700">Wedding Date</label>
//             <input
//               type="date"
//               value={weddingDate}
//               onChange={(e) => setWeddingDate(e.target.value)}
//               className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
//             />
//           </div>
//           <div>
//             <label className="block text-xs font-semibold uppercase text-stone-700">Venue / Location</label>
//             <input
//               type="text"
//               placeholder="Villa Cimbrone, Ravello"
//               value={venueNote}
//               onChange={(e) => setVenueNote(e.target.value)}
//               className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
//             />
//           </div>
//         </div>

//         <div>
//           <label className="block text-xs font-semibold uppercase text-stone-700">Welcome Note for Guests</label>
//           <textarea
//             rows={3}
//             value={welcomeMessage}
//             onChange={(e) => setWelcomeMessage(e.target.value)}
//             placeholder="We're so grateful to celebrate with you..."
//             className="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
//           />
//         </div>

//         <button type="submit" className="rounded-xl bg-stone-900 px-6 py-3 text-sm font-medium text-white hover:bg-stone-800">
//           Launch Registry
//         </button>
//       </form>

//       {qrWedding && (
//         <QrInviteModal
//           open={Boolean(qrWedding)}
//           onClose={() => setQrWedding(null)}
//           coupleNames={qrWedding.couple_names}
//           weddingDate={qrWedding.wedding_date}
//           slug={qrWedding.slug}
//         />
//       )}
//     </div>
//   );
// }


"use client";

import { QrInviteModal } from "@/components/QrInviteModal";
import { ApiError, apiFetch } from "@/lib/api";
import { WeddingSummary } from "@/lib/types";
import { ExternalLink, Plus, QrCode, Settings } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation"; // Added this import
import { useEffect, useState } from "react";

export default function DashboardPage() {
  const router = useRouter(); // Added this
  const [weddings, setWeddings] = useState<WeddingSummary[]>([]);
  const [coupleNames, setCoupleNames] = useState("");
  const [slug, setSlug] = useState("");
  const [weddingDate, setWeddingDate] = useState("");
  const [venueNote, setVenueNote] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [qrWedding, setQrWedding] = useState<WeddingSummary | null>(null);

  const loadWeddings = async () => {
    try {
      const data = await apiFetch<WeddingSummary[]>("/weddings");
      setWeddings(data);
    } catch (err) {
      // If the cookie is missing or expired, kick them back to login
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login?next=/dashboard");
      } else {
        console.error("Failed to load weddings", err);
      }
    }
  };

  useEffect(() => {
    loadWeddings();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
        }),
      });
      setCoupleNames("");
      setSlug("");
      setWeddingDate("");
      setVenueNote("");
      setWelcomeMessage("");
      await loadWeddings();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create registry.");
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 space-y-12">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-3xl text-stone-900">Your Wedding Registries</h1>
          <p className="text-sm text-stone-600">Manage gift lists, guest notes, and printable QR invitations.</p>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {weddings.map((w) => (
          <div key={w.id} className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-serif text-2xl text-stone-900">{w.couple_names}</h2>
                <p className="text-xs font-mono text-stone-500">/w/{w.slug}</p>
              </div>
              <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-900">
                {w.claimed_gifts} / {w.total_gifts} Claimed
              </span>
            </div>

            {w.wedding_date && <p className="mt-3 text-sm text-stone-600">Date: {w.wedding_date}</p>}
            {w.venue_note && <p className="text-sm text-stone-500">{w.venue_note}</p>}

            <div className="mt-6 flex flex-wrap gap-2.5">
              <Link
                href={`/w/${w.slug}/manage`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800"
              >
                <Settings className="h-3.5 w-3.5" /> Manage Gifts
              </Link>
              <button
                onClick={() => setQrWedding(w)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2 text-xs font-medium hover:bg-stone-100"
              >
                <QrCode className="h-3.5 w-3.5" /> QR Invite
              </button>
              <Link
                href={`/w/${w.slug}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2 text-xs font-medium hover:bg-stone-100"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Guest View
              </Link>
            </div>
          </div>
        ))}
      </div>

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
            <label className="block text-xs font-semibold uppercase text-stone-700">Wedding Date</label>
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