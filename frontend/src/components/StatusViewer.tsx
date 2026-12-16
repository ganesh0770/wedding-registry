"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { StatusItem } from "@/lib/status-api";
import { ChevronLeft, ChevronRight, Trash2, X } from "lucide-react";

const backgroundClasses: Record<string, string> = {
  rose: "bg-gradient-to-br from-rose-600 to-amber-500",
  violet: "bg-gradient-to-br from-violet-700 to-fuchsia-500",
  amber: "bg-gradient-to-br from-amber-600 to-orange-500",
  emerald: "bg-gradient-to-br from-emerald-700 to-teal-500",
  sky: "bg-gradient-to-br from-sky-700 to-cyan-500",
};

interface StatusViewerProps {
  statuses: StatusItem[];
  authorName: string;
  isOwn: boolean;
  onClose: () => void;
  onViewed: (statusId: string) => Promise<void>;
  onDelete: (statusId: string) => Promise<void>;
}

export default function StatusViewer({
  statuses,
  authorName,
  isOwn,
  onClose,
  onViewed,
  onDelete,
}: StatusViewerProps) {
  const [index, setIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const current = statuses[index];

  const next = useCallback(() => {
    if (index + 1 >= statuses.length) onClose();
    else setIndex((previous) => previous + 1);
  }, [index, onClose, statuses.length]);

  const previous = useCallback(() => {
    if (index > 0) setIndex((value) => value - 1);
  }, [index]);

  useEffect(() => {
    if (!current) {
      onClose();
      return;
    }

    let finished = false;
    const advance = () => {
      if (finished) return;
      finished = true;
      next();
    };
    const startedAt = Date.now();
    setProgress(0);
    setError(null);
    const interval = setInterval(() => {
      setProgress(Math.min(100, ((Date.now() - startedAt) / 5000) * 100));
    }, 50);
    const timeout = setTimeout(advance, 5000);
    if (!isOwn) {
      void onViewed(current.id).catch((viewError) => {
        if (viewError instanceof ApiError && viewError.status === 404) advance();
        else setError(viewError instanceof Error ? viewError.message : "Could not mark this status as viewed.");
      });
    }
    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [current, isOwn, next, onClose, onViewed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") next();
      if (event.key === "ArrowLeft") previous();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [next, onClose, previous]);

  if (!current) return null;

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await onDelete(current.id);
      onClose();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete this status.");
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black text-white" role="dialog" aria-modal="true" aria-label={`${authorName}'s statuses`}>
      <div className="absolute left-0 right-0 top-0 z-20 flex gap-1 px-3 pt-[max(env(safe-area-inset-top),0.75rem)]">
        {statuses.map((status, statusIndex) => (
          <span key={status.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/35">
            <span
              className="block h-full rounded-full bg-white"
              style={{
                width: statusIndex < index ? "100%" : statusIndex === index ? `${progress}%` : "0%",
              }}
            />
          </span>
        ))}
      </div>
      <header className="absolute left-0 right-0 top-5 z-20 flex items-center justify-between gap-3 px-4 pt-[env(safe-area-inset-top)]">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{authorName}</p>
          <time className="text-xs text-white/70" dateTime={current.created_at}>
            {new Date(current.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </time>
        </div>
        <div className="flex items-center gap-2">
          {isOwn && (
            <button type="button" onClick={() => void handleDelete()} disabled={deleting} aria-label="Delete status" className="rounded-full bg-black/30 p-2 hover:bg-black/50 disabled:opacity-50">
              <Trash2 className="h-5 w-5" />
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close status viewer" className="rounded-full bg-black/30 p-2 hover:bg-black/50">
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      <div className={`flex h-full w-full items-center justify-center px-5 pb-20 pt-24 ${backgroundClasses[current.background_color] || backgroundClasses.rose}`}>
        {current.content_type === "image" ? (
          <div className="flex max-h-full max-w-full flex-col items-center">
            {current.media_url ? (
              <img src={current.media_url} alt={current.media_filename || `${authorName}'s status`} className="max-h-[70dvh] max-w-full rounded-xl object-contain" />
            ) : (
              <p className="rounded-xl bg-black/25 p-5 text-sm">This image is unavailable.</p>
            )}
            {current.content && <p className="mt-4 max-w-xl break-words text-center text-lg font-medium">{current.content}</p>}
          </div>
        ) : (
          <p className="max-w-2xl whitespace-pre-wrap break-words text-center font-serif text-3xl font-semibold sm:text-5xl">
            {current.content}
          </p>
        )}
      </div>

      {isOwn && (
        <div className="absolute bottom-0 left-0 right-0 z-20 bg-black/35 px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-3">
          <p className="text-sm font-semibold">Seen by {current.view_count}</p>
          {current.viewers.length > 0 && (
            <p className="mt-1 max-h-16 overflow-y-auto text-xs text-white/80">
              {current.viewers.map((viewer) => viewer.full_name).join(", ")}
            </p>
          )}
        </div>
      )}
      {error && <p role="alert" className="absolute bottom-4 left-4 right-4 z-30 rounded-lg bg-black/75 p-3 text-center text-sm">{error}</p>}

      <button type="button" onClick={previous} aria-label="Previous status" className="absolute bottom-16 left-0 top-20 z-10 flex w-1/4 items-center justify-start pl-2 sm:pl-8">
        <ChevronLeft className="h-7 w-7 opacity-30" />
      </button>
      <button type="button" onClick={next} aria-label="Next status" className="absolute bottom-16 right-0 top-20 z-10 flex w-1/4 items-center justify-end pr-2 sm:pr-8">
        <ChevronRight className="h-7 w-7 opacity-30" />
      </button>
    </div>
  );
}
