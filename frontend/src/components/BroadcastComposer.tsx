"use client";

import { useState } from "react";
import { BroadcastSendPayload, BroadcastTemplate } from "@/lib/broadcast-api";
import { uploadChatMedia } from "@/lib/upload-media";

interface BroadcastComposerProps {
  templates: BroadcastTemplate[];
  onSend: (payload: BroadcastSendPayload) => Promise<void>;
}

const templateStarter: Record<BroadcastTemplate["key"], string> = {
  announcement: "Hello everyone,",
  wedding_update: "A quick wedding update:",
  registry_reminder: "A gentle registry reminder:",
  thank_you: "Thank you so much for your support!",
};

export default function BroadcastComposer({ templates, onSend }: BroadcastComposerProps) {
  const [content, setContent] = useState("");
  const [templateKey, setTemplateKey] = useState<BroadcastTemplate["key"] | "">("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const attachment = file ? await uploadChatMedia(file) : null;
      const payload: BroadcastSendPayload = {
        content: content.trim() || null,
        message_type: attachment?.message_type || "text",
        scheduled_at: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        template_key: templateKey || null,
        ...(attachment
          ? {
              media_key: attachment.media_key,
              media_filename: attachment.media_filename,
              media_content_type: attachment.media_content_type,
              media_size: attachment.media_size,
            }
          : {}),
      };
      await onSend(payload);
      setContent("");
      setTemplateKey("");
      setScheduledAt("");
      setFile(null);
      const input = document.getElementById("broadcast-attachment") as HTMLInputElement | null;
      if (input) input.value = "";
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not send this broadcast.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="font-serif text-xl text-stone-900">New announcement</h2>
      <label className="block text-sm font-medium text-stone-700">
        Template
        <select
          value={templateKey}
          onChange={(event) => {
            const key = event.target.value as BroadcastTemplate["key"] | "";
            setTemplateKey(key);
            if (key && !content.trim()) setContent(templateStarter[key]);
          }}
          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2"
        >
          <option value="">Write from scratch</option>
          {templates.map((template) => (
            <option key={template.key} value={template.key}>{template.label}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium text-stone-700">
        Message
        <textarea
          value={content}
          onChange={(event) => setContent(event.target.value)}
          rows={5}
          maxLength={10000}
          placeholder="Write an announcement for your recipients"
          className="mt-1 w-full resize-y rounded-lg border border-stone-300 px-3 py-2"
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium text-stone-700">
          Attachment (optional)
          <input
            id="broadcast-attachment"
            type="file"
            onChange={(event) => setFile(event.target.files?.[0] || null)}
            className="mt-1 block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-rose-50 file:px-3 file:py-2 file:text-rose-900"
          />
          {file && <span className="mt-1 block truncate text-xs text-stone-500">{file.name}</span>}
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Schedule (optional)
          <input
            type="datetime-local"
            value={scheduledAt}
            onChange={(event) => setScheduledAt(event.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2"
          />
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <button
        type="submit"
        disabled={busy || (!content.trim() && !file)}
        className="w-full rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {busy ? "Uploading and sending…" : scheduledAt ? "Schedule announcement" : "Send announcement"}
      </button>
    </form>
  );
}
