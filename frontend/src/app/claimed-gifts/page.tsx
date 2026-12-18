"use client";

import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { ClaimedGiftSummary } from "@/lib/types";
import { Camera, Gift, Link2, ScanLine } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

type BarcodeResult = { rawValue: string };
type BarcodeDetectorLike = { detect: (source: HTMLVideoElement) => Promise<BarcodeResult[]> };
type BarcodeDetectorConstructor = new (options: { formats: string[] }) => BarcodeDetectorLike;

function getRegistrySlug(rawValue: string): string | null {
  try {
    const parsed = new URL(rawValue.trim(), typeof window !== "undefined" ? window.location.origin : "https://example.invalid");
    const segments = parsed.pathname.split("/").filter(Boolean);
    const registryIndex = segments.indexOf("w");
    const slug = registryIndex >= 0 ? segments[registryIndex + 1] : null;
    return slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug) ? slug : null;
  } catch {
    return null;
  }
}

export default function ClaimedGiftsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanActiveRef = useRef(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimedGifts, setClaimedGifts] = useState<ClaimedGiftSummary[]>([]);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ claimed_gifts: ClaimedGiftSummary[]; owned_weddings: unknown[] }>("/profile/activity")
      .then((activity) => setClaimedGifts(activity.claimed_gifts))
      .catch(() => setClaimedGifts([]));
  }, [user]);

  const stopCamera = useCallback(() => {
    scanActiveRef.current = false;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const openRegistry = useCallback((raw: string) => {
    const slug = getRegistrySlug(raw);
    if (!slug) {
      setError("That QR code or URL does not contain a valid EverGift registry link. Paste a link like https://example.com/w/registry-name.");
      return;
    }
    stopCamera();
    router.push(`/w/${encodeURIComponent(slug)}`);
  }, [router, stopCamera]);

  const startCamera = async () => {
    setError(null);
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
    if (!Detector) {
      setError("QR scanning is not supported by this browser. Paste the registry invite URL below instead.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is unavailable. Open this page on HTTPS or paste the registry invite URL.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      streamRef.current = stream;
      setCameraOpen(true);
    } catch (err) {
      stopCamera();
      setError(err instanceof Error ? err.message : "Could not open the camera. Check browser permissions.");
    }
  };

  // Wait until the conditional video element is mounted before attaching the camera stream.
  useEffect(() => {
    if (!cameraOpen) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
    if (!video || !stream || !Detector) {
      setError("Camera scanner could not be started. Paste the registry invite URL instead.");
      stopCamera();
      return;
    }

    let disposed = false;
    const detector = new Detector({ formats: ["qr_code"] });
    video.srcObject = stream;
    const scan = async () => {
      if (disposed || !scanActiveRef.current || !videoRef.current) return;
      try {
        const codes = await detector.detect(video);
        const match = codes.find((code) => getRegistrySlug(code.rawValue));
        if (match) {
          scanActiveRef.current = false;
          openRegistry(match.rawValue);
          return;
        }
      } catch {
        scanActiveRef.current = false;
        setError("Could not read this QR code. Try again or paste the invite URL.");
        stopCamera();
        return;
      }
      if (!disposed && scanActiveRef.current) window.requestAnimationFrame(() => void scan());
    };

    void video.play().then(() => {
      if (disposed) return;
      scanActiveRef.current = true;
      window.requestAnimationFrame(() => void scan());
    }).catch(() => {
      setError("Could not start the camera preview. Check browser permissions and try again.");
      stopCamera();
    });

    return () => {
      disposed = true;
      scanActiveRef.current = false;
    };
  }, [cameraOpen, openRegistry, stopCamera]);

  const handlePasteSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    openRegistry(inviteUrl);
  };

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6 sm:py-12">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-rose-800">Gift claiming</p>
        <h1 className="mt-2 font-serif text-3xl text-stone-900 sm:text-4xl">Claimed & available gifts</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600">Scan a registry QR code or paste its invite URL. You can view all gifts, including already claimed and still available items, without signing in.</p>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}

      <div className="grid gap-5 md:grid-cols-2">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center gap-2 text-rose-800"><Camera className="h-5 w-5" /><h2 className="font-serif text-2xl text-stone-900">Scan registry QR</h2></div>
          <p className="mt-2 text-sm text-stone-600">Use your phone's rear camera to scan the EverGift QR invite.</p>
          {cameraOpen ? (
            <div className="mt-4 space-y-3">
              <video ref={videoRef} playsInline muted className="aspect-video w-full rounded-xl bg-stone-950 object-cover" />
              <button type="button" onClick={stopCamera} className="w-full rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50">Stop camera</button>
            </div>
          ) : (
            <button type="button" onClick={() => void startCamera()} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-3 text-sm font-medium text-white hover:bg-stone-800">
              <ScanLine className="h-4 w-4" /> Open camera scanner
            </button>
          )}
          <p className="mt-3 text-xs text-stone-500">Camera scanning requires browser permission and is available on supported browsers over HTTPS.</p>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center gap-2 text-rose-800"><Link2 className="h-5 w-5" /><h2 className="font-serif text-2xl text-stone-900">Paste invite URL</h2></div>
          <form onSubmit={handlePasteSubmit} className="mt-4 space-y-3">
            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700" htmlFor="registry-invite-url">Registry invite link</label>
            <input id="registry-invite-url" type="url" required value={inviteUrl} onChange={(event) => setInviteUrl(event.target.value)} placeholder="https://your-site.com/w/registry-name" className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-3 text-sm" />
            <button type="submit" className="w-full rounded-xl border border-stone-900 px-4 py-3 text-sm font-semibold text-stone-900 hover:bg-stone-50">Open registry & view gifts</button>
          </form>
          <p className="mt-4 text-xs text-stone-500">When the registry opens, use the All, Available, and Claimed filters to review its complete gift list and select an available gift.</p>
        </section>
      </div>

      {user && (
        <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div><h2 className="font-serif text-2xl text-stone-900">Gifts you claimed</h2><p className="mt-1 text-sm text-stone-500">Your signed-in claim history.</p></div>
            <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-900">{claimedGifts.length}</span>
          </div>
          {claimedGifts.length ? (
            <div className="mt-4 divide-y divide-stone-100">
              {claimedGifts.map((gift) => (
                <div key={gift.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-stone-100 text-rose-800">
                      <Gift className="h-5 w-5" />
                      {gift.image_url && <img src={gift.image_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={(event) => event.currentTarget.remove()} />}
                    </div>
                    <div className="min-w-0"><p className="truncate text-sm font-semibold text-stone-900">{gift.title}</p><p className="text-xs text-stone-500">{gift.wedding_couple_names}</p></div>
                  </div>
                  <Link href={`/w/${gift.wedding_slug}`} className="shrink-0 rounded-lg border border-stone-300 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50">View registry</Link>
                </div>
              ))}
            </div>
          ) : <p className="mt-4 text-sm text-stone-500">No gifts claimed from this account yet.</p>}
        </section>
      )}
      <p className="text-xs text-stone-400">You do not need an account to browse or claim a gift. An account helps you keep track of gifts you've selected.</p>
    </main>
  );
}
