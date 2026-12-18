"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, MoreHorizontal, Pencil, RotateCcw, Send, Trash2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { VoicePlayer } from "@/components/VoicePlayer";
import { VoiceRecorder } from "@/components/VoiceRecorder";
import {
  ChatConversation,
  ChatMessage,
  ChatSocketEvent,
  deleteChatMessage,
  listChatConversations,
  listChatMessages,
  markChatConversationRead,
  restoreChatMessage,
  sendChatMessage,
  sendChatMessagePayload,
  transcribeVoiceMessage,
  updateChatMessage,
} from "@/lib/chat-api";
import { useChatSocket } from "@/lib/use-chat-socket";
import { uploadVoiceMedia } from "@/lib/upload-media";

export default function VendorChatPage() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const { user, loading: authLoading, logout } = useAuth();
  const router = useRouter();
  const [conversation, setConversation] = useState<ChatConversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [transcribing, setTranscribing] = useState<Record<string, boolean>>({});
  const [actionMenuId, setActionMenuId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const onSocketEvent = useCallback((event: ChatSocketEvent) => {
    if (event.type === "account_suspended") {
      setError(event.reason || "This account has been suspended.");
      void logout().finally(() => router.replace("/login"));
      return;
    }
    if (event.type === "account_warning") {
      setError(event.reason || "You have received an account warning.");
      return;
    }
    if (event.conversation_id !== conversationId) return;
    if (
      (event.type === "message_updated" || event.type === "message_deleted") &&
      event.message
    ) {
      setMessages((current) => current.map((message) =>
        message.id === event.message!.id
          ? { ...message, ...event.message!, sender_name: message.sender_name }
          : message
      ));
      return;
    }
    if (event.type === "message_hidden" && event.message_id && event.user_id === user?.id) {
      setMessages((current) => current.filter((message) => message.id !== event.message_id));
      return;
    }
    if (event.type !== "message" || !event.message) return;
    setMessages((current) => current.some((message) => message.id === event.message!.id)
      ? current
      : [...current, event.message!].sort((a, b) => a.created_at.localeCompare(b.created_at)));
    if (event.message.sender_id !== user?.id) {
      void markChatConversationRead(conversationId).catch((err: unknown) => {
        console.error("Could not mark vendor chat as read.", err);
      });
    }
  }, [conversationId, logout, router, user?.id]);

  const { connected, connectionError } = useChatSocket(Boolean(user?.is_workspace_guest && conversationId), onSocketEvent);

  const saveEdit = async (messageId: string) => {
    setPendingId(messageId);
    try {
      const updated = await updateChatMessage(messageId, editDraft);
      setMessages((current) => current.map((message) =>
        message.id === messageId ? { ...message, ...updated, sender_name: message.sender_name } : message
      ));
      setEditingId(null);
      setEditDraft("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not edit this message.");
    } finally {
      setPendingId(null);
    }
  };

  const deleteMessage = async (messageId: string, forEveryone: boolean) => {
    if (forEveryone && !window.confirm("Delete this message for everyone? You can restore it for 5 minutes.")) return;
    setPendingId(messageId);
    setActionMenuId(null);
    try {
      const result = await deleteChatMessage(messageId, forEveryone);
      if (result.message) {
        setMessages((current) => current.map((message) =>
          message.id === messageId ? { ...message, ...result.message!, sender_name: message.sender_name } : message
        ));
      } else {
        setMessages((current) => current.filter((message) => message.id !== messageId));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete this message.");
    } finally {
      setPendingId(null);
    }
  };

  const restoreMessage = async (messageId: string) => {
    setPendingId(messageId);
    try {
      const restored = await restoreChatMessage(messageId);
      setMessages((current) => current.map((message) =>
        message.id === messageId ? { ...message, ...restored, sender_name: message.sender_name } : message
      ));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not restore this message.");
    } finally {
      setPendingId(null);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    if (!user.is_workspace_guest) {
      setError("This private chat is available only to its invited vendor.");
      setLoading(false);
      return;
    }
    let active = true;
    Promise.all([listChatConversations(), listChatMessages(conversationId)])
      .then(async ([conversations, loadedMessages]) => {
        if (!active) return;
        const found = conversations.find((item) => item.id === conversationId);
        if (!found) throw new Error("This conversation is not assigned to your vendor account.");
        setConversation(found);
        setMessages(loadedMessages.sort((a, b) => a.created_at.localeCompare(b.created_at)));
        await markChatConversationRead(conversationId);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Could not load this chat.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [authLoading, user, conversationId]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    setError("");
    try {
      const message = await sendChatMessage(conversationId, content);
      setMessages((current) => current.some((item) => item.id === message.id)
        ? current
        : [...current, message].sort((a, b) => a.created_at.localeCompare(b.created_at)));
      setDraft("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send this message.");
    } finally {
      setSending(false);
    }
  };

  const sendVoice = async (blob: Blob, filename: string, contentType: string, durationSeconds: number) => {
    setSending(true);
    setError("");
    try {
      const media = await uploadVoiceMedia(blob, filename, contentType);
      const message = await sendChatMessagePayload(conversationId, {
        content: null,
        ...media,
        duration_seconds: durationSeconds,
      });
      setMessages((current) => current.some((item) => item.id === message.id)
        ? current
        : [...current, message].sort((a, b) => a.created_at.localeCompare(b.created_at)));
    } finally {
      setSending(false);
    }
  };

  const transcribe = async (message: ChatMessage) => {
    setTranscribing((current) => ({ ...current, [message.id]: true }));
    setError("");
    try {
      const result = await transcribeVoiceMessage(conversationId, message.id);
      setMessages((current) => current.map((item) => item.id === message.id
        ? { ...item, transcript_text: result.transcript_text }
        : item));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not transcribe this voice message.");
    } finally {
      setTranscribing((current) => ({ ...current, [message.id]: false }));
    }
  };

  const peer = conversation?.participants.find((participant) => participant.id !== user?.id);

  return (
    <main className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-3xl flex-col px-3 py-5 sm:px-6 sm:py-8">
      <button onClick={() => router.push("/")} className="mb-4 inline-flex w-fit items-center gap-1 text-sm font-medium text-stone-600 hover:text-rose-900"><ArrowLeft className="h-4 w-4" /> Home</button>
      <section className="flex min-h-[70vh] flex-1 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <header className="flex items-center justify-between border-b border-stone-200 px-4 py-4 sm:px-6">
          <div><h1 className="font-serif text-xl text-stone-900">{peer?.full_name || "Wedding planning chat"}</h1><p className="mt-0.5 text-xs text-stone-500">Private vendor conversation</p></div>
          <span className={`h-2.5 w-2.5 rounded-full ${connected ? "bg-emerald-500" : "bg-stone-300"}`} aria-label={connected ? "Connected" : "Connecting"} />
        </header>
        <div className="flex-1 space-y-3 overflow-y-auto bg-[#FAF8F5] p-4 sm:p-6">
          {loading && <p className="text-center text-sm text-stone-500">Loading conversation…</p>}
          {!loading && messages.length === 0 && <p className="mt-10 text-center text-sm text-stone-500">This is the start of your private conversation.</p>}
          {messages.map((message) => {
            const mine = message.sender_id === user?.id;
            const deleted = Boolean(message.deleted_at);
            const canEdit = mine && !deleted && message.message_type === "text" &&
              Date.now() - Date.parse(message.created_at) <= 15 * 60 * 1000;
            return <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <article className={`max-w-[85%] rounded-2xl px-4 py-2.5 shadow-sm ${mine ? "rounded-br-sm bg-rose-900 text-white" : "rounded-bl-sm bg-white text-stone-800"}`}>
                {!mine && <p className="mb-1 text-xs font-semibold text-rose-900">{message.sender_name}</p>}
                {deleted ? (
                  <p className={`italic ${mine ? "text-rose-100" : "text-stone-500"}`}>This message was deleted</p>
                ) : editingId === message.id ? (
                  <div className="mt-2 space-y-2">
                    <textarea
                      aria-label="Edit message"
                      value={editDraft}
                      onChange={(event) => setEditDraft(event.target.value)}
                      maxLength={10000}
                      rows={3}
                      className="w-full rounded-lg border border-stone-300 bg-white p-2 text-sm text-stone-900"
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditingId(null)} className="rounded-lg px-2 py-1 text-xs">Cancel</button>
                      <button
                        type="button"
                        disabled={!editDraft.trim() || pendingId === message.id}
                        onClick={() => void saveEdit(message.id)}
                        className="rounded-lg bg-white px-3 py-1 text-xs font-semibold text-rose-900 disabled:opacity-50"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : message.message_type === "voice" ? (
                  <VoicePlayer
                    src={message.media_url}
                    durationSeconds={message.duration_seconds}
                    transcriptText={message.transcript_text}
                    onTranscribe={message.transcript_text === null ? () => void transcribe(message) : undefined}
                    transcribing={!!transcribing[message.id]}
                  />
                ) : <p className="whitespace-pre-wrap break-words text-sm">{message.content || (message.message_type === "image" ? "Image" : "Attachment")}</p>}
                {message.edited_at && !deleted && <p className="mt-1 text-right text-[10px] opacity-70">edited</p>}
                <p className={`mt-1 text-right text-[10px] ${mine ? "text-rose-100" : "text-stone-400"}`}>{new Date(message.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>
                {!deleted && editingId !== message.id && (
                  <div className="mt-1 flex justify-end">
                    <div className="relative">
                      <button
                        type="button"
                        aria-label="More message actions"
                        aria-expanded={actionMenuId === message.id}
                        onClick={() => setActionMenuId((current) => current === message.id ? null : message.id)}
                        className="rounded-lg p-1.5 opacity-70 hover:bg-white/10"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                      {actionMenuId === message.id && (
                        <div className="absolute bottom-full right-0 z-30 mb-2 min-w-44 rounded-xl border border-stone-200 bg-white p-1.5 text-stone-900 shadow-lg">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(message.id);
                                setEditDraft(message.content || "");
                                setActionMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-stone-100"
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit message
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={pendingId === message.id}
                            onClick={() => void deleteMessage(message.id, false)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-stone-100 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete for me
                          </button>
                          {mine && (
                            <button
                              type="button"
                              disabled={pendingId === message.id}
                              onClick={() => void deleteMessage(message.id, true)}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete for everyone
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {deleted && (
                  <div className="mt-1 flex justify-end gap-2">
                    {mine && (
                      <button
                        type="button"
                        disabled={pendingId === message.id}
                        onClick={() => void restoreMessage(message.id)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-rose-100 hover:bg-white/10 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Restore
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pendingId === message.id}
                      onClick={() => void deleteMessage(message.id, false)}
                      className={`rounded-lg px-2 py-1 text-xs hover:bg-white/10 disabled:opacity-50 ${mine ? "text-rose-100" : "text-stone-700"}`}
                    >
                      Delete for me
                    </button>
                  </div>
                )}
              </article>
            </div>;
          })}
          {connectionError && <p className="text-center text-xs text-stone-500">{connectionError} Reconnecting…</p>}
        </div>
        {error && <p role="alert" className="border-t border-rose-100 bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p>}
        {!user && !authLoading ? <div className="p-4 text-center text-sm text-stone-600">Sign in using the invitation link to access this chat.</div> :
          <form onSubmit={(event) => void submit(event)} className="flex items-end gap-2 border-t border-stone-200 p-3 sm:p-4">
            <textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={5000} rows={1} placeholder="Write a message…" aria-label="Message" className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-rose-500 focus:outline-none" />
            <button disabled={!draft.trim() || sending || !user?.is_workspace_guest} aria-label="Send message" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-900 text-white disabled:opacity-50"><Send className="h-4 w-4" /></button>
            <VoiceRecorder disabled={sending || !user?.is_workspace_guest} onSend={sendVoice} />
          </form>}
      </section>
    </main>
  );
}
