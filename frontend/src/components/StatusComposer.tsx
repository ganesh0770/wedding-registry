"use client";

import { FormEvent, useRef, useState } from "react";
import { X } from "lucide-react";
import { createStatus } from "@/lib/status-api";
import { uploadChatMedia } from "@/lib/upload-media";

type StatusColor = "rose" | "violet" | "amber" | "emerald" | "sky";

const backgrounds: { value: StatusColor; label: string; className: string }[] = [
  { value: "rose", label: "Rose", className: "bg-gradient-to-br from-rose-500 to-amber-400" },
  { value: "violet", label: "Violet", className: "bg-gradient-to-br from-violet-600 to-fuchsia-400" },
  { value: "amber", label: "Amber", className: "bg-gradient-to-br from-amber-500 to-orange-400" },
  { value: "emerald", label: "Emerald", className: "bg-gradient-to-br from-emerald-600 to-teal-400" },
  { value: "sky", label: "Sky", className: "bg-gradient-to-br from-sky-600 to-cyan-400" },
];

interface StatusComposerProps {
  onClose: () => void;
  onCreated: () => void;
}

export default function StatusComposer({ onClose, onCreated }: StatusComposerProps) {
  const [mode, setMode] = useState<"text" | "image">("text");
  const [content, setContent] = useState("");
  const [backgroundColor, setBackgroundColor] = useState<StatusColor>("rose");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "text" && !content.trim()) {
      setError("Write something before posting.");
      return;
    }
    if (mode === "image" && !file) {
      setError("Choose an image before posting.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      if (mode === "image" && file) {
        if (!file.type.startsWith("image/")) throw new Error("Choose a supported image file.");
        const uploaded = await uploadChatMedia(file);
        if (uploaded.message_type !== "image") throw new Error("The selected file is not an image.");
        await createStatus({
          content_type: "image",
          content: content.trim() || null,
          background_color: backgroundColor,
          media_key: uploaded.media_key,
          media_filename: uploaded.media_filename,
          media_content_type: uploaded.media_content_type,
          media_size: uploaded.media_size,
        });
      } else {
        await createStatus({
          content_type: "text",
          content: content.trim(),
          background_color: backgroundColor,
        });
      }
      onCreated();
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not post this status.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-stone-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        aria-labelledby="status-composer-heading"
        className="max-h-[100dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#FAF8F5] px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="status-composer-heading" className="font-serif text-2xl text-stone-900">
              New status
            </h2>
            <p className="mt-1 text-sm text-stone-500">Statuses disappear after 24 hours.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close status composer" className="rounded-full p-1.5 text-stone-500 hover:bg-stone-200">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 flex rounded-xl border border-stone-200 bg-white p-1">
          {(["text", "image"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setMode(value);
                setError(null);
              }}
              className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium capitalize ${
                mode === value ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              {value}
            </button>
          ))}
        </div>

        {mode === "text" ? (
          <>
            <label className="mt-4 block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Your status
              <textarea
                autoFocus
                value={content}
                onChange={(event) => setContent(event.target.value)}
                maxLength={500}
                rows={4}
                placeholder="Share a little update..."
                className="mt-1 w-full resize-y rounded-xl border border-stone-300 bg-white px-3.5 py-3 text-sm font-normal normal-case tracking-normal"
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-2" aria-label="Choose a gradient background">
              {backgrounds.map((background) => (
                <button
                  key={background.value}
                  type="button"
                  aria-label={`${background.label} background`}
                  aria-pressed={backgroundColor === background.value}
                  onClick={() => setBackgroundColor(background.value)}
                  className={`h-9 w-9 rounded-full ${background.className} ${
                    backgroundColor === background.value ? "ring-2 ring-stone-900 ring-offset-2" : ""
                  }`}
                />
              ))}
            </div>
          </>
        ) : (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const selected = event.target.files?.[0] || null;
                event.target.value = "";
                setFile(selected);
                setError(null);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 w-full rounded-xl border border-dashed border-stone-400 bg-white px-4 py-8 text-sm text-stone-700 hover:bg-stone-50"
            >
              {file ? file.name : "Choose an image"}
            </button>
            <label className="mt-4 block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Caption (optional)
              <textarea
                value={content}
                onChange={(event) => setContent(event.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Add a caption..."
                className="mt-1 w-full resize-y rounded-xl border border-stone-300 bg-white px-3.5 py-3 text-sm font-normal normal-case tracking-normal"
              />
            </label>
          </>
        )}

        {error && <p role="alert" className="mt-3 text-sm text-rose-800">{error}</p>}
        <button
          type="submit"
          disabled={submitting || (mode === "text" && !content.trim()) || (mode === "image" && !file)}
          className="mt-5 w-full rounded-xl bg-stone-900 px-4 py-3 text-sm font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? (mode === "image" ? "Uploading..." : "Posting...") : "Post status"}
        </button>
      </form>
    </div>
  );
}
