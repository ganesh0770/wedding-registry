"use client";

import { useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Check, Copy, Download, X } from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
  coupleNames: string;
  weddingDate?: string | null;
  slug: string;
}

export function QrInviteModal({ open, onClose, coupleNames, weddingDate, slug }: Props) {
  const [copied, setCopied] = useState(false);
  const qrWrapperRef = useRef<HTMLDivElement>(null);

  if (!open) return null;

  const baseUrl =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const shareUrl = `${baseUrl}/w/${slug}`;

  const copyLink = async () => {
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadInvitePng = () => {
    const qrCanvas = qrWrapperRef.current?.querySelector("canvas");
    if (!qrCanvas) return;

    const card = document.createElement("canvas");
    card.width = 720;
    card.height = 960;
    const ctx = card.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#FAF7F2";
    ctx.fillRect(0, 0, card.width, card.height);

    ctx.strokeStyle = "#B89B72";
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, card.width - 72, card.height - 72);

    ctx.fillStyle = "#881337";
    ctx.font = "600 18px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("WEDDING GIFT REGISTRY", card.width / 2, 130);

    ctx.fillStyle = "#1C1917";
    ctx.font = "italic 46px Georgia, serif";
    ctx.fillText(coupleNames, card.width / 2, 205);

    if (weddingDate) {
      ctx.fillStyle = "#57534E";
      ctx.font = "22px Georgia, serif";
      ctx.fillText(weddingDate, card.width / 2, 255);
    }

    const qrSize = 360;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect((card.width - qrSize) / 2 - 20, 310, qrSize + 40, qrSize + 40);
    ctx.drawImage(qrCanvas, (card.width - qrSize) / 2, 330, qrSize, qrSize);

    ctx.fillStyle = "#44403C";
    ctx.font = "20px sans-serif";
    ctx.fillText("Scan with your camera to view our registry", card.width / 2, 765);

    ctx.fillStyle = "#78716C";
    ctx.font = "16px monospace";
    ctx.fillText(shareUrl, card.width / 2, 810);

    const link = document.createElement("a");
    link.download = `${slug}-registry-invite.png`;
    link.href = card.toDataURL("image/png");
    link.click();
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
          aria-label="Close modal"
        >
          <X className="h-5 w-5" />
        </button>

        <p className="text-xs font-semibold uppercase tracking-widest text-rose-800">Share Registry</p>
        <h3 className="mt-1 font-serif text-2xl text-stone-900">{coupleNames}</h3>
        <p className="mt-1 text-sm text-stone-600">
          Print this QR code on wedding invitations or share the direct link with guests.
        </p>

        <div
          ref={qrWrapperRef}
<<<<<<< HEAD
          className="my-4 flex flex-col items-center justify-center rounded-xl border border-stone-200 bg-white p-4 sm:my-6 sm:p-6"
        >
          <QRCodeCanvas value={shareUrl} size={210} level="H" fgColor="#1c1917" />
          <span className="mt-3 max-w-full break-all text-center text-xs font-mono text-stone-500">{shareUrl}</span>
=======
          className="my-6 flex flex-col items-center justify-center rounded-xl border border-stone-200 bg-white p-6"
        >
          <QRCodeCanvas value={shareUrl} size={210} level="H" fgColor="#1c1917" />
          <span className="mt-3 text-xs font-mono text-stone-500">{shareUrl}</span>
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button
            onClick={copyLink}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-800 hover:bg-stone-100"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied!" : "Copy Invite Link"}
          </button>
          <button
            onClick={downloadInvitePng}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-stone-800"
          >
            <Download className="h-4 w-4" />
            Download PNG Card
          </button>
        </div>
      </div>
    </div>
  );
}
