"use client";

import { Phone, PhoneOff, Video } from "lucide-react";
import { CallState } from "@/lib/use-webrtc-call";

interface CallModalProps {
  call: CallState;
  busy: boolean;
  onAccept: () => void;
  onReject: () => void;
}

export default function CallModal({ call, busy, onAccept, onReject }: CallModalProps) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="incoming-call-title"
        className="w-full max-w-sm rounded-3xl bg-white p-7 text-center shadow-2xl"
      >
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-rose-100 text-rose-800">
          {call.media === "video" ? <Video className="h-7 w-7" /> : <Phone className="h-7 w-7" />}
        </div>
        <h2 id="incoming-call-title" className="mt-4 font-serif text-2xl text-stone-900">
          {call.peerName}
        </h2>
        <p className="mt-1 text-sm text-stone-500">Incoming {call.media} call</p>
        {call.error && <p className="mt-4 text-sm text-rose-700">{call.error}</p>}
        <div className="mt-7 flex justify-center gap-5">
          <button
            type="button"
            onClick={onReject}
            className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700"
            aria-label="Reject call"
          >
            <PhoneOff className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={onAccept}
            disabled={busy}
            className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
            aria-label="Accept call"
          >
            {call.media === "video" ? <Video className="h-6 w-6" /> : <Phone className="h-6 w-6" />}
          </button>
        </div>
        {busy && <p className="mt-4 text-xs text-stone-500">Connecting...</p>}
      </section>
    </div>
  );
}
