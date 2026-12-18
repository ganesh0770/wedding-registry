"use client";

import CallModal from "@/components/CallModal";
import CallOverlay from "@/components/CallOverlay";
import CallTranscriptViewer from "@/components/CallTranscriptViewer";
import ChannelNavigation from "@/components/ChannelNavigation";
import MessageSearch from "@/components/MessageSearch";
import StatusBar from "@/components/StatusBar";
import StatusComposer from "@/components/StatusComposer";
import StatusViewer from "@/components/StatusViewer";
import { VoicePlayer } from "@/components/VoicePlayer";
import { VoiceRecorder } from "@/components/VoiceRecorder";
import { ApiError } from "@/lib/api";
import { createPortal } from "react-dom";
import { useAuth } from "@/lib/auth-context";
import {
  ChatConversation,
  ChatMessage,
  ChatSocketEvent,
  ChatUser,
  addChatParticipant,
  createChatConversation,
  deleteChatMessage,
  listChatConversations,
  listChatMessages,
  listChatMessagesAround,
  markChatConversationRead,
  removeChatParticipant,
  requestChatPayment,
  restoreChatMessage,
  searchChatUsers,
  sendChatMessage,
  sendChatMessagePayload,
  startAIConversation,
  toggleChatMessageReaction,
  transcribeVoiceMessage,
  updateChatMessage,
} from "@/lib/chat-api";
import {
  disablePushNotifications,
  enablePushNotifications,
  syncExistingPushSubscription,
} from "@/lib/notifications";
import { SearchResult } from "@/lib/search-api";
import {
  StatusAuthorGroup,
  StatusItem,
  deleteStatus,
  listMyStatuses,
  listStatuses,
  markStatusViewed,
} from "@/lib/status-api";
import { uploadChatMedia, uploadVoiceMedia } from "@/lib/upload-media";
import { useCallRecording } from "@/lib/use-call-recording";
import { useChatSocket } from "@/lib/use-chat-socket";
import { useWebRtcCall } from "@/lib/use-webrtc-call";
import { CallMedia } from "@/lib/webrtc";
import {
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  History,
  MapPin,
  Check,
  CheckCheck,
  DollarSign,
  LogOut,
  MessageCircle,
  MessageSquareReply,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Phone,
  PhoneOff,
  Plus,
  RotateCcw,
  Send,
  Smile,
  Sparkles,
  Trash2,
  UserPlus,
  UserRoundX,
  Users,
  Video,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

const PAGE_SIZE = 50;

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()].sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
}

function conversationTitle(
  conversation: ChatConversation,
  currentUserId: string,
) {
  if (conversation.is_group) return conversation.name || "Group conversation";
  return (
    conversation.participants.find(
      (participant) => participant.id !== currentUserId,
    )?.full_name || "Conversation"
  );
}

function formatPaymentAmount(
  amountCents: number | null,
  currency: string | null,
) {
  const amount = (amountCents || 0) / 100;
  const code = currency?.toUpperCase() || "USD";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}

function callHistoryLabel(message: ChatMessage, isMine: boolean) {
  let details: { media?: string; duration_seconds?: number } = {};
  try {
    details = JSON.parse(message.content || "{}");
  } catch {
    details = {};
  }
  const media = details.media === "video" ? "video" : "voice";
  if (message.message_type === "missed_call")
    return isMine ? `No answer · ${media} call` : `Missed ${media} call`;
  if (message.message_type === "rejected_call")
    return isMine ? `${media} call declined` : `You declined a ${media} call`;
  const duration = Math.max(0, details.duration_seconds || 0);
  return `${media === "video" ? "Video" : "Voice"} call · ${Math.floor(duration / 60)}:${(
    duration % 60
  )
    .toString()
    .padStart(2, "0")}`;
}

export default function ChatPage() {
  const { user, loading: authLoading, logout } = useAuth();
  const router = useRouter();
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searchTargetId, setSearchTargetId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [reactionMenuMessageId, setReactionMenuMessageId] = useState<
    string | null
  >(null);
  const [messageActionMenuId, setMessageActionMenuId] = useState<string | null>(
    null,
  );
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [messageActionPending, setMessageActionPending] = useState<
    string | null
  >(null);
  const [statusGroups, setStatusGroups] = useState<StatusAuthorGroup[]>([]);
  const [myStatuses, setMyStatuses] = useState<StatusItem[]>([]);
  const [statusComposerOpen, setStatusComposerOpen] = useState(false);
  const [statusViewer, setStatusViewer] = useState<{
    statuses: StatusItem[];
    authorName: string;
    isOwn: boolean;
  } | null>(null);
  const [aiStreaming, setAiStreaming] = useState<Record<string, string>>({});
  const [onlineUsers, setOnlineUsers] = useState<Set<string>>(new Set());
  const [typingUsers, setTypingUsers] = useState<Record<string, Set<string>>>(
    {},
  );
  const [readBy, setReadBy] = useState<Record<string, string>>({});
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [draft, setDraft] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [manageGroupOpen, setManageGroupOpen] = useState(false);
  const [memberQuery, setMemberQuery] = useState("");
  const [memberSearchResults, setMemberSearchResults] = useState<ChatUser[]>(
    [],
  );
  const [memberActionUserId, setMemberActionUserId] = useState<string | null>(
    null,
  );
  const [memberError, setMemberError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [transcribingMessages, setTranscribingMessages] = useState<Set<string>>(
    new Set(),
  );
  const [startingAI, setStartingAI] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDescription, setPaymentDescription] = useState("");
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [isGroup, setIsGroup] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [userQuery, setUserQuery] = useState("");
  const [users, setUsers] = useState<ChatUser[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [phoneInvite, setPhoneInvite] = useState("");
  const [callHistoryOnly, setCallHistoryOnly] = useState(false);
  const [sharingLocation, setSharingLocation] = useState(false);
  const [contactShareOpen, setContactShareOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const conversationRef = useRef(conversations);
  const activeIdRef = useRef(activeId);
  const messagesRef = useRef(messages);
  const messageListRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const loadingOlderRef = useRef(false);
  const preserveScrollRef = useRef<number | null>(null);
  const typingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const lastTypingSentAtRef = useRef(0);
  const aiTimeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const statusRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const callControllerRef = useRef<{
    handleCallEvent: (event: ChatSocketEvent) => void;
  } | null>(null);
  const recordingControllerRef = useRef<{
    handleEvent: (event: ChatSocketEvent) => void;
    stopRecording: () => Promise<void>;
  } | null>(null);
  const [callSummaryStreams, setCallSummaryStreams] = useState<
    Record<string, string>
  >({});
  const [transcriptRefreshKey, setTranscriptRefreshKey] = useState(0);
  const [callAccepting, setCallAccepting] = useState(false);

  useEffect(() => {
    if (!shareMenuOpen) return;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShareMenuOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [shareMenuOpen]);
  useEffect(() => {
    conversationRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (!authLoading && !user) router.replace("/login?next=%2Fchat");
  }, [authLoading, user, router]);

  const loadConversations = useCallback(async () => {
    const data = await listChatConversations();
    conversationRef.current = data;
    setConversations(data);
    return data;
  }, []);

  const refreshStatuses = useCallback(async () => {
    const [feed, own] = await Promise.all([listStatuses(), listMyStatuses()]);
    setStatusGroups(feed);
    setMyStatuses(own);
    return { feed, own };
  }, []);

  const handleOpenStatuses = useCallback(
    async (userId: string, authorName: string, isOwn: boolean) => {
      try {
        const latest = await refreshStatuses();
        const statuses = isOwn
          ? latest.own
          : latest.feed.find((group) => group.user_id === userId)?.statuses ||
            [];
        if (!statuses.length) {
          setError("These statuses have expired or are no longer available.");
          return;
        }
        setStatusViewer({ statuses, authorName, isOwn });
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : "Could not open statuses.",
        );
      }
    },
    [refreshStatuses],
  );

  const handleStatusViewed = useCallback(async (statusId: string) => {
    await markStatusViewed(statusId);
  }, []);

  const handleStatusDeleted = useCallback(
    async (statusId: string) => {
      await deleteStatus(statusId);
      await refreshStatuses();
    },
    [refreshStatuses],
  );

  const handleStatusViewerClose = useCallback(() => {
    setStatusViewer(null);
    void refreshStatuses().catch((err) =>
      setError(
        err instanceof ApiError ? err.message : "Could not refresh statuses.",
      ),
    );
  }, [refreshStatuses]);

  const handleStatusCreated = useCallback(() => {
    void refreshStatuses().catch((err) =>
      setError(
        err instanceof ApiError ? err.message : "Could not refresh statuses.",
      ),
    );
  }, [refreshStatuses]);

  useEffect(() => {
    if (!user) return;
    setLoadingConversations(true);
    loadConversations()
      .catch((err) =>
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not load conversations.",
        ),
      )
      .finally(() => setLoadingConversations(false));
  }, [user, loadConversations]);

  useEffect(() => {
    if (!user) return;
    void refreshStatuses().catch((err) =>
      setError(
        err instanceof ApiError ? err.message : "Could not load statuses.",
      ),
    );
  }, [user, refreshStatuses]);

  useEffect(() => {
    let active = true;
    if (!user) {
      setNotificationsEnabled(false);
      return;
    }
    void syncExistingPushSubscription()
      .then((enabled) => {
        if (active) setNotificationsEnabled(enabled);
      })
      .catch((err) => {
        if (active)
          setError(
            err instanceof Error
              ? err.message
              : "Could not sync notifications.",
          );
      });
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(
    () => () => {
      for (const timeout of typingTimersRef.current.values())
        clearTimeout(timeout);
      typingTimersRef.current.clear();
      for (const timeout of aiTimeoutsRef.current.values())
        clearTimeout(timeout);
      aiTimeoutsRef.current.clear();
      if (statusRefreshTimerRef.current)
        clearTimeout(statusRefreshTimerRef.current);
    },
    [],
  );

  const openConversation = useCallback(
    async (conversationId: string, aroundMessageId?: string) => {
      activeIdRef.current = conversationId;
      setActiveId(conversationId);
      setReplyTarget(null);
      setCallHistoryOnly(false);
      setContactShareOpen(false);
      setReactionMenuMessageId(null);
      setMessages([]);
      setLoadingMessages(true);
      setError(null);
      try {
        const history = aroundMessageId
          ? await listChatMessagesAround(conversationId, aroundMessageId)
          : await listChatMessages(conversationId);
        if (activeIdRef.current !== conversationId) return;
        setMessages(history);
        setHasMore(history.length === PAGE_SIZE);
        const currentConversation = conversationRef.current.find(
          (item) => item.id === conversationId,
        );
        const peerReadAt = currentConversation?.participants
          .filter((participant) => participant.id !== user?.id)
          .map((participant) => participant.last_read_at)
          .sort()
          .at(-1);
        if (peerReadAt) {
          setReadBy((previous) =>
            !previous[conversationId] ||
            Date.parse(peerReadAt) > Date.parse(previous[conversationId])
              ? { ...previous, [conversationId]: peerReadAt }
              : previous,
          );
        }
        await markChatConversationRead(conversationId);
        setConversations((previous) =>
          previous.map((conversation) =>
            conversation.id === conversationId
              ? { ...conversation, unread_count: 0 }
              : conversation,
          ),
        );
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : "Could not load messages.",
        );
      } finally {
        if (activeIdRef.current === conversationId) setLoadingMessages(false);
      }
    },
    [user?.id],
  );

  const handleSearchResult = useCallback(
    async (result: SearchResult) => {
      if (!result.conversation_id || !result.message) return;
      setSearchTargetId(result.message.id);
      await openConversation(result.conversation_id, result.message.id);
      window.setTimeout(() => {
        document
          .getElementById(`message-${result.message!.id}`)
          ?.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
      }, 80);
      window.setTimeout(() => setSearchTargetId(null), 3000);
    },
    [openConversation],
  );

  const applyReactionGroups = useCallback(
    (messageId: string, reactions: ChatMessage["reactions"]) => {
      setMessages((previous) =>
        previous.map((message) =>
          message.id === messageId ? { ...message, reactions } : message,
        ),
      );
      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.last_message?.id === messageId
            ? {
                ...conversation,
                last_message: { ...conversation.last_message, reactions },
              }
            : conversation,
        ),
      );
    },
    [],
  );

  const applyMessageUpdate = useCallback((updatedMessage: ChatMessage) => {
    if (updatedMessage.deleted_at) {
      setReplyTarget((previous) =>
        previous?.id === updatedMessage.id ? null : previous,
      );
    }
    setMessages((previous) =>
      previous.map((message) =>
        message.id === updatedMessage.id
          ? {
              ...message,
              ...updatedMessage,
              sender_name: message.sender_name,
              reply_to: updatedMessage.deleted_at
                ? null
                : (updatedMessage.reply_to ?? message.reply_to),
              reactions: updatedMessage.deleted_at
                ? updatedMessage.reactions
                : updatedMessage.reactions.length
                  ? updatedMessage.reactions
                  : message.reactions,
            }
          : message,
      ),
    );
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.last_message?.id === updatedMessage.id
          ? {
              ...conversation,
              last_message: {
                ...conversation.last_message,
                ...updatedMessage,
                sender_name: conversation.last_message.sender_name,
                reply_to: updatedMessage.deleted_at
                  ? null
                  : (updatedMessage.reply_to ??
                    conversation.last_message.reply_to),
                reactions: updatedMessage.deleted_at
                  ? updatedMessage.reactions
                  : updatedMessage.reactions.length
                    ? updatedMessage.reactions
                    : conversation.last_message.reactions,
              },
            }
          : conversation,
      ),
    );
  }, []);

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      setReactionMenuMessageId(null);
      try {
        const result = await toggleChatMessageReaction(messageId, emoji);
        applyReactionGroups(messageId, result.reactions);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not update this reaction.",
        );
      }
    },
    [applyReactionGroups],
  );

  const handleSaveEdit = useCallback(
    async (messageId: string) => {
      setMessageActionPending(messageId);
      try {
        const updatedMessage = await updateChatMessage(messageId, editDraft);
        applyMessageUpdate(updatedMessage);
        setEditingMessageId(null);
        setEditDraft("");
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not edit this message.",
        );
      } finally {
        setMessageActionPending(null);
      }
    },
    [applyMessageUpdate, editDraft],
  );

  const handleDeleteMessage = useCallback(
    async (messageId: string, forEveryone: boolean) => {
      if (
        forEveryone &&
        !window.confirm(
          "Delete this message for everyone? You can restore it for 5 minutes.",
        )
      )
        return;
      setMessageActionPending(messageId);
      setMessageActionMenuId(null);
      try {
        const result = await deleteChatMessage(messageId, forEveryone);
        if (result.message) {
          applyMessageUpdate(result.message);
        } else {
          setMessages((previous) =>
            previous.filter((message) => message.id !== messageId),
          );
          setReplyTarget((previous) =>
            previous?.id === messageId ? null : previous,
          );
          void loadConversations().catch((err) =>
            setError(
              err instanceof ApiError
                ? err.message
                : "Could not refresh conversations.",
            ),
          );
        }
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not delete this message.",
        );
      } finally {
        setMessageActionPending(null);
      }
    },
    [applyMessageUpdate, loadConversations],
  );

  const handleRestoreMessage = useCallback(
    async (messageId: string) => {
      setMessageActionPending(messageId);
      try {
        const restoredMessage = await restoreChatMessage(messageId);
        applyMessageUpdate(restoredMessage);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not restore this message.",
        );
      } finally {
        setMessageActionPending(null);
      }
    },
    [applyMessageUpdate],
  );

  const clearAiTimeout = useCallback((conversationId: string) => {
    const timeout = aiTimeoutsRef.current.get(conversationId);
    if (timeout) clearTimeout(timeout);
    aiTimeoutsRef.current.delete(conversationId);
  }, []);

  const clearAiStream = useCallback(
    (conversationId: string) => {
      clearAiTimeout(conversationId);
      setAiStreaming((previous) => {
        const next = { ...previous };
        delete next[conversationId];
        return next;
      });
    },
    [clearAiTimeout],
  );

  const resetAiTimeout = useCallback(
    (conversationId: string) => {
      clearAiTimeout(conversationId);
      aiTimeoutsRef.current.set(
        conversationId,
        setTimeout(() => {
          aiTimeoutsRef.current.delete(conversationId);
          setAiStreaming((previous) => {
            const next = { ...previous };
            delete next[conversationId];
            return next;
          });
          setError("EverGift Assistant timed out. Please try again.");
        }, 60000),
      );
    },
    [clearAiTimeout],
  );

  const handleStartAI = async () => {
    setStartingAI(true);
    setError(null);
    try {
      const conversation = await startAIConversation();
      await loadConversations();
      await openConversation(conversation.id);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not open EverGift Assistant.",
      );
    } finally {
      setStartingAI(false);
    }
  };

  useEffect(() => {
    const container = messageListRef.current;
    if (!container) return;
    if (preserveScrollRef.current !== null) {
      container.scrollTop += container.scrollHeight - preserveScrollRef.current;
      preserveScrollRef.current = null;
    } else {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages]);

  const handleSocketEvent = useCallback(
    (event: ChatSocketEvent) => {
      if (event.type === "account_suspended") {
        setError(event.reason || "This account has been suspended.");
        void logout().finally(() => router.replace("/login"));
        return;
      }
      if (event.type === "account_warning") {
        setError(event.reason || "You have received an account warning.");
        return;
      }
      if (event.type.startsWith("call_")) {
        if (event.type === "call_hangup" && recordingControllerRef.current) {
          void recordingControllerRef.current.stopRecording().finally(() => {
            callControllerRef.current?.handleCallEvent(event);
          });
          return;
        }
        callControllerRef.current?.handleCallEvent(event);
        return;
      }
      if (event.type.startsWith("recording_")) {
        recordingControllerRef.current?.handleEvent(event);
        return;
      }
      if (event.type === "call_transcript_ready") {
        recordingControllerRef.current?.handleEvent(event);
        setTranscriptRefreshKey((current) => current + 1);
        return;
      }
      if (event.type === "call_summary_chunk" && event.call_id) {
        setCallSummaryStreams((current) => ({
          ...current,
          [event.call_id!]: `${current[event.call_id!] || ""}${event.content || ""}`,
        }));
        return;
      }
      if (event.type === "call_summary_done" && event.call_id) {
        setTranscriptRefreshKey((current) => current + 1);
        setCallSummaryStreams((current) => {
          const next = { ...current };
          delete next[event.call_id!];
          return next;
        });
        return;
      }
      if (event.type === "status_update") {
        if (statusRefreshTimerRef.current)
          clearTimeout(statusRefreshTimerRef.current);
        statusRefreshTimerRef.current = setTimeout(() => {
          statusRefreshTimerRef.current = null;
          void refreshStatuses().catch((err) =>
            setError(
              err instanceof ApiError
                ? err.message
                : "Could not refresh statuses.",
            ),
          );
        }, 300);
        return;
      }
      if (
        (event.type === "message_update" || event.type === "message_updated") &&
        event.message
      ) {
        applyMessageUpdate(event.message);
        return;
      }
      if (event.type === "message_deleted" && event.message) {
        applyMessageUpdate(event.message);
        return;
      }
      if (
        event.type === "message_hidden" &&
        event.message_id &&
        event.user_id === user?.id
      ) {
        setMessages((previous) =>
          previous.filter((message) => message.id !== event.message_id),
        );
        setReplyTarget((previous) =>
          previous?.id === event.message_id ? null : previous,
        );
        void loadConversations().catch((err) =>
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not refresh conversations.",
          ),
        );
        return;
      }
      if (
        (event.type === "reaction_added" ||
          event.type === "reaction_removed") &&
        event.message_id &&
        event.reactions
      ) {
        applyReactionGroups(event.message_id, event.reactions);
        return;
      }
      if (event.conversation_id && event.type === "ai_start") {
        setAiStreaming((previous) => ({
          ...previous,
          [event.conversation_id!]: "",
        }));
        resetAiTimeout(event.conversation_id);
        return;
      }
      if (event.conversation_id && event.type === "ai_chunk") {
        setAiStreaming((previous) => ({
          ...previous,
          [event.conversation_id!]: `${previous[event.conversation_id!] || ""}${event.content || ""}`,
        }));
        resetAiTimeout(event.conversation_id);
        return;
      }
      if (event.conversation_id && event.type === "ai_done") {
        clearAiStream(event.conversation_id);
        if (event.message && activeIdRef.current === event.conversation_id) {
          setMessages((previous) => mergeMessages(previous, [event.message!]));
          void markChatConversationRead(event.conversation_id).catch((err) =>
            setError(
              err instanceof ApiError
                ? err.message
                : "Could not mark messages as read.",
            ),
          );
        }
        void loadConversations().catch((err) =>
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not refresh conversations.",
          ),
        );
        return;
      }
      if (event.conversation_id && event.type === "ai_error") {
        clearAiStream(event.conversation_id);
        setError(
          event.error ||
            "EverGift Assistant could not respond. Please try again.",
        );
        return;
      }
      if (event.type === "presence_snapshot") {
        setOnlineUsers(
          new Set(Array.isArray(event.online) ? event.online : []),
        );
        return;
      }
      if (event.type === "presence" && event.user_id) {
        setOnlineUsers((previous) => {
          const next = new Set(previous);
          if (event.online) next.add(event.user_id!);
          else next.delete(event.user_id!);
          return next;
        });
        return;
      }
      if (
        event.type === "typing" &&
        event.conversation_id &&
        event.user_id &&
        event.user_id !== user?.id
      ) {
        const timerKey = `${event.conversation_id}:${event.user_id}`;
        const oldTimer = typingTimersRef.current.get(timerKey);
        if (oldTimer) clearTimeout(oldTimer);
        setTypingUsers((previous) => {
          const members = new Set(previous[event.conversation_id!] || []);
          members.add(event.user_id!);
          return { ...previous, [event.conversation_id!]: members };
        });
        typingTimersRef.current.set(
          timerKey,
          setTimeout(() => {
            setTypingUsers((previous) => {
              const members = new Set(previous[event.conversation_id!] || []);
              members.delete(event.user_id!);
              const next = { ...previous };
              if (members.size) next[event.conversation_id!] = members;
              else delete next[event.conversation_id!];
              return next;
            });
            typingTimersRef.current.delete(timerKey);
          }, 3000),
        );
        return;
      }
      if (event.type === "read" && event.conversation_id && event.read_at) {
        setReadBy((previous) =>
          !previous[event.conversation_id!] ||
          Date.parse(event.read_at!) >
            Date.parse(previous[event.conversation_id!])
            ? { ...previous, [event.conversation_id!]: event.read_at! }
            : previous,
        );
        return;
      }
      if (event.type === "conversation_update" && event.conversation_id) {
        void loadConversations().catch((err) =>
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not refresh conversations.",
          ),
        );
        if (
          event.action === "member_removed" &&
          event.user_id === user?.id &&
          activeIdRef.current === event.conversation_id
        ) {
          activeIdRef.current = null;
          setActiveId(null);
          setMessages([]);
          setManageGroupOpen(false);
        }
        return;
      }
      if (event.type !== "message" || !event.message || !event.conversation_id)
        return;
      const { message, conversation_id: conversationId } = event;
      const isActive = activeIdRef.current === conversationId;
      if (
        !conversationRef.current.some(
          (conversation) => conversation.id === conversationId,
        )
      ) {
        void loadConversations().catch((err) =>
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not refresh conversations.",
          ),
        );
      }
      setConversations((previous) => {
        const existing = previous.find(
          (conversation) => conversation.id === conversationId,
        );
        if (!existing) return previous;
        const updated = {
          ...existing,
          last_message: message,
          unread_count:
            isActive || message.sender_id === user?.id
              ? 0
              : existing.unread_count + 1,
        };
        const next = previous.map((conversation) =>
          conversation.id === conversationId ? updated : conversation,
        );
        next.sort(
          (a, b) =>
            new Date(b.last_message?.created_at || b.created_at).getTime() -
            new Date(a.last_message?.created_at || a.created_at).getTime(),
        );
        conversationRef.current = next;
        return next;
      });
      if (isActive) {
        setMessages((previous) => mergeMessages(previous, [message]));
        void markChatConversationRead(conversationId)
          .then(() =>
            setConversations((previous) =>
              previous.map((conversation) =>
                conversation.id === conversationId
                  ? { ...conversation, unread_count: 0 }
                  : conversation,
              ),
            ),
          )
          .catch((err) =>
            setError(
              err instanceof ApiError
                ? err.message
                : "Could not mark messages as read.",
            ),
          );
      }
    },
    [
      applyMessageUpdate,
      applyReactionGroups,
      clearAiStream,
      loadConversations,
      logout,
      refreshStatuses,
      resetAiTimeout,
      router,
      user?.id,
    ],
  );

  const { connected, connectionError, sendEvent } = useChatSocket(
    Boolean(user),
    handleSocketEvent,
  );
  const callController = useWebRtcCall(sendEvent);
  const callRecording = useCallRecording(
    callController.call,
    callController.localStream,
    callController.remoteStream,
    user?.id,
  );

  useEffect(() => {
    callControllerRef.current = callController;
    recordingControllerRef.current = callRecording;
    return () => {
      callControllerRef.current = null;
      recordingControllerRef.current = null;
    };
  }, [callController, callRecording]);

  const acceptCall = useCallback(async () => {
    setCallAccepting(true);
    try {
      await callController.acceptCall();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not accept the call.",
      );
    } finally {
      setCallAccepting(false);
    }
  }, [callController]);

  const hangUpCall = useCallback(async () => {
    await callRecording.stopRecording();
    callController.hangUp();
  }, [callController, callRecording]);

  const togglePushNotifications = useCallback(async () => {
    setNotificationsLoading(true);
    setError(null);
    try {
      if (notificationsEnabled) {
        await disablePushNotifications();
        setNotificationsEnabled(false);
      } else {
        await enablePushNotifications();
        setNotificationsEnabled(true);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not update notification settings.",
      );
    } finally {
      setNotificationsLoading(false);
    }
  }, [notificationsEnabled]);

  const loadOlderMessages = async () => {
    const conversationId = activeIdRef.current;
    const firstMessage = messagesRef.current[0];
    if (!conversationId || !firstMessage || loadingOlderRef.current || !hasMore)
      return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    preserveScrollRef.current = messageListRef.current?.scrollHeight ?? 0;
    try {
      const older = await listChatMessages(
        conversationId,
        firstMessage.created_at,
      );
      setMessages((previous) => mergeMessages(older, previous));
      setHasMore(older.length === PAGE_SIZE);
    } catch (err) {
      preserveScrollRef.current = null;
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load older messages.",
      );
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  };

  const handleSend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    const conversationId = activeId;
    if (!content || !conversationId || sending) return;
    const isAiConversation =
      conversationRef.current
        .find((conversation) => conversation.id === conversationId)
        ?.participants.some((participant) => participant.is_ai) || false;
    if (isAiConversation) {
      setAiStreaming((previous) => ({ ...previous, [conversationId]: "" }));
      resetAiTimeout(conversationId);
    }
    setSending(true);
    setError(null);
    try {
      const message = await sendChatMessage(
        conversationId,
        content,
        replyTarget?.id,
      );
      setMessages((previous) => mergeMessages(previous, [message]));
      setDraft("");
      setReplyTarget(null);
      setConversations((previous) => {
        const next = previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, last_message: message }
            : conversation,
        );
        next.sort(
          (a, b) =>
            new Date(b.last_message?.created_at || b.created_at).getTime() -
            new Date(a.last_message?.created_at || a.created_at).getTime(),
        );
        conversationRef.current = next;
        return next;
      });
    } catch (err) {
      if (isAiConversation) clearAiStream(conversationId);
      setError(
        err instanceof ApiError ? err.message : "Message could not be sent.",
      );
    } finally {
      setSending(false);
    }
  };

  const inviteByPhone = () => {
    const digits = phoneInvite.replace(/[^0-9]/g, "");
    if (digits.length < 7 || digits.length > 15) {
      setPeopleError("Enter a valid phone number with country code.");
      return;
    }
    const inviteLink = `${window.location.origin}/signup?next=%2Fchat`;
    const text = `Join me on EverGift so we can chat and plan together: ${inviteLink}`;
    window.open(
      `https://wa.me/${digits}?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer",
    );
    setPeopleError(null);
  };

  const handleShareLocation = async () => {
    const conversationId = activeIdRef.current;
    if (!conversationId || sharingLocation || !navigator.geolocation) {
      setError(
        "Location sharing is unavailable in this browser or conversation.",
      );
      return;
    }
    setSharingLocation(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const mapLink = `https://www.google.com/maps?q=${coords.latitude},${coords.longitude}`;
          const message = await sendChatMessage(
            conversationId,
            `📍 Shared location: ${mapLink}`,
          );
          setMessages((previous) => mergeMessages(previous, [message]));
          setConversations((previous) => {
            const next = previous.map((conversation) =>
              conversation.id === conversationId
                ? { ...conversation, last_message: message }
                : conversation,
            );
            next.sort(
              (a, b) =>
                new Date(b.last_message?.created_at || b.created_at).getTime() -
                new Date(a.last_message?.created_at || a.created_at).getTime(),
            );
            conversationRef.current = next;
            return next;
          });
        } catch (err) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not share your location.",
          );
        } finally {
          setSharingLocation(false);
        }
      },
      (geoError) => {
        setError(
          geoError.code === geoError.PERMISSION_DENIED
            ? "Location permission was denied."
            : "Could not determine your location.",
        );
        setSharingLocation(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  };

  const handleShareContact = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const conversationId = activeIdRef.current;
    const name = contactName.trim();
    const phone = contactPhone.trim();
    const email = contactEmail.trim();
    if (!conversationId || !name || (!phone && !email) || sending) return;
    setSending(true);
    setError(null);
    try {
      const card = [
        "👤 Shared contact",
        `Name: ${name}`,
        phone ? `Phone: ${phone}` : null,
        email ? `Email: ${email}` : null,
      ]
        .filter(Boolean)
        .join("\n");
      const message = await sendChatMessage(conversationId, card);
      setMessages((previous) => mergeMessages(previous, [message]));
      setConversations((previous) => {
        const next = previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, last_message: message }
            : conversation,
        );
        next.sort(
          (a, b) =>
            new Date(b.last_message?.created_at || b.created_at).getTime() -
            new Date(a.last_message?.created_at || a.created_at).getTime(),
        );
        conversationRef.current = next;
        return next;
      });
      setContactName("");
      setContactPhone("");
      setContactEmail("");
      setContactShareOpen(false);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not share this contact.",
      );
    } finally {
      setSending(false);
    }
  };

  const handlePaymentRequestSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    const conversationId = activeIdRef.current;
    const amount = Number(paymentAmount);
    const amountCents = Math.round(amount * 100);
    if (
      !conversationId ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      Math.abs(amount * 100 - amountCents) > 1e-8 ||
      amountCents > 100_000_000 ||
      !paymentDescription.trim()
    ) {
      setPaymentError("Enter a valid amount and payment description.");
      return;
    }

    setPaymentSubmitting(true);
    setPaymentError(null);
    try {
      const message = await requestChatPayment(conversationId, {
        amount_cents: amountCents,
        description: paymentDescription.trim(),
      });
      setMessages((previous) => mergeMessages(previous, [message]));
      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, last_message: message }
            : conversation,
        ),
      );
      setPaymentOpen(false);
      setPaymentAmount("");
      setPaymentDescription("");
    } catch (err) {
      setPaymentError(
        err instanceof ApiError
          ? err.message
          : "Could not create a payment request.",
      );
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const handleFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const isAiConversation =
      conversationRef.current
        .find((conversation) => conversation.id === activeId)
        ?.participants.some((participant) => participant.is_ai) || false;
    if (!file || !activeId || sending || isAiConversation) return;
    setSending(true);
    setError(null);
    try {
      const media = await uploadChatMedia(file);
      const message = await sendChatMessagePayload(activeId, {
        content: null,
        ...media,
        reply_to_message_id: replyTarget?.id,
      });
      setMessages((previous) => mergeMessages(previous, [message]));
      setReplyTarget(null);
      setConversations((previous) => {
        const next = previous.map((conversation) =>
          conversation.id === activeId
            ? { ...conversation, last_message: message }
            : conversation,
        );
        next.sort(
          (a, b) =>
            new Date(b.last_message?.created_at || b.created_at).getTime() -
            new Date(a.last_message?.created_at || a.created_at).getTime(),
        );
        conversationRef.current = next;
        return next;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not send this file.",
      );
    } finally {
      setSending(false);
    }
  };

  const handleVoiceMessage = async (
    blob: Blob,
    filename: string,
    contentType: string,
    durationSeconds: number,
  ) => {
    const conversationId = activeIdRef.current;
    if (!conversationId || sending)
      throw new Error("Choose a conversation before sending a voice message.");
    const isAiConversation =
      conversationRef.current
        .find((conversation) => conversation.id === conversationId)
        ?.participants.some((participant) => participant.is_ai) || false;
    if (isAiConversation)
      throw new Error(
        "Voice messages are not available in EverGift Assistant conversations.",
      );
    setSending(true);
    try {
      const media = await uploadVoiceMedia(blob, filename, contentType);
      const message = await sendChatMessagePayload(conversationId, {
        content: null,
        ...media,
        duration_seconds: durationSeconds,
        reply_to_message_id: replyTarget?.id,
      });
      setMessages((previous) => mergeMessages(previous, [message]));
      setReplyTarget(null);
      setConversations((previous) => {
        const next = previous.map((conversation) =>
          conversation.id === conversationId
            ? { ...conversation, last_message: message }
            : conversation,
        );
        next.sort(
          (a, b) =>
            new Date(b.last_message?.created_at || b.created_at).getTime() -
            new Date(a.last_message?.created_at || a.created_at).getTime(),
        );
        conversationRef.current = next;
        return next;
      });
    } finally {
      setSending(false);
    }
  };

  const handleVoiceTranscription = async (message: ChatMessage) => {
    setTranscribingMessages((current) => new Set(current).add(message.id));
    setError(null);
    try {
      const result = await transcribeVoiceMessage(
        message.conversation_id,
        message.id,
      );
      const updatedMessage = {
        ...message,
        transcript_text: result.transcript_text,
      };
      setMessages((previous) => mergeMessages(previous, [updatedMessage]));
      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === message.conversation_id
            ? {
                ...conversation,
                last_message:
                  conversation.last_message?.id === message.id
                    ? updatedMessage
                    : conversation.last_message,
              }
            : conversation,
        ),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not transcribe this voice message.",
      );
    } finally {
      setTranscribingMessages((current) => {
        const next = new Set(current);
        next.delete(message.id);
        return next;
      });
    }
  };

  useEffect(() => {
    if (!composeOpen) return;
    const timeout = setTimeout(() => {
      searchChatUsers(userQuery)
        .then(setUsers)
        .catch((err) =>
          setPeopleError(
            err instanceof ApiError ? err.message : "Could not search users.",
          ),
        );
    }, 250);
    return () => clearTimeout(timeout);
  }, [composeOpen, userQuery]);

  useEffect(() => {
    if (!manageGroupOpen || !activeId) return;
    const timeout = setTimeout(() => {
      searchChatUsers(memberQuery)
        .then(setMemberSearchResults)
        .catch((err) =>
          setMemberError(
            err instanceof ApiError ? err.message : "Could not search users.",
          ),
        );
    }, 250);
    return () => clearTimeout(timeout);
  }, [manageGroupOpen, activeId, memberQuery]);

  const toggleSelectedUser = (selectedId: string) => {
    setSelectedUserIds((previous) => {
      if (previous.includes(selectedId))
        return previous.filter((id) => id !== selectedId);
      return isGroup ? [...previous, selectedId] : [selectedId];
    });
  };

  const handleCreateConversation = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (!selectedUserIds.length || (isGroup && !groupName.trim())) return;
    setCreating(true);
    setPeopleError(null);
    try {
      const conversation = await createChatConversation({
        participant_ids: selectedUserIds,
        is_group: isGroup,
        name: isGroup ? groupName.trim() : null,
      });
      const refreshed = await loadConversations();
      setComposeOpen(false);
      setIsGroup(false);
      setGroupName("");
      setUserQuery("");
      setSelectedUserIds([]);
      if (!refreshed.some((item) => item.id === conversation.id)) {
        await loadConversations();
      }
      await openConversation(conversation.id);
    } catch (err) {
      setPeopleError(
        err instanceof ApiError
          ? err.message
          : "Could not create conversation.",
      );
    } finally {
      setCreating(false);
    }
  };

  const handleAddGroupMember = async (userId: string) => {
    const conversationId = activeIdRef.current;
    if (!conversationId || memberActionUserId) return;
    setMemberActionUserId(userId);
    setMemberError(null);
    try {
      await addChatParticipant(conversationId, userId);
      await loadConversations();
      setMemberQuery("");
      setMemberSearchResults([]);
    } catch (err) {
      setMemberError(
        err instanceof ApiError ? err.message : "Could not add this member.",
      );
    } finally {
      setMemberActionUserId(null);
    }
  };

  const handleRemoveGroupMember = async (userId: string) => {
    const conversationId = activeIdRef.current;
    if (!conversationId || memberActionUserId) return;
    setMemberActionUserId(userId);
    setMemberError(null);
    try {
      await removeChatParticipant(conversationId, userId);
      if (userId === user?.id) {
        activeIdRef.current = null;
        setActiveId(null);
        setMessages([]);
        setManageGroupOpen(false);
      }
      await loadConversations();
    } catch (err) {
      setMemberError(
        err instanceof ApiError ? err.message : "Could not remove this member.",
      );
    } finally {
      setMemberActionUserId(null);
    }
  };

  const activeConversation =
    conversations.find((conversation) => conversation.id === activeId) || null;
  const activePeer = activeConversation?.participants.find(
    (participant) => participant.id !== user?.id,
  );
  const activeParticipantIds = new Set(
    activeConversation?.participants.map((participant) => participant.id) || [],
  );
  const availableMemberUsers = memberSearchResults.filter(
    (person) => !activeParticipantIds.has(person.id),
  );
  const activeTypingNames = activeConversation
    ? [...(typingUsers[activeConversation.id] || [])]
        .map(
          (id) =>
            activeConversation.participants.find(
              (participant) => participant.id === id,
            )?.full_name,
        )
        .filter((name): name is string => Boolean(name))
    : [];

  const startCall = useCallback(
    async (media: CallMedia) => {
      if (!activeConversation || !activePeer || !connected) {
        setError("Wait for chat to connect before starting a call.");
        return;
      }
      setError(null);
      try {
        await callController.startCall(
          activeConversation.id,
          activePeer.id,
          activePeer.full_name,
          media,
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not start the call.",
        );
      }
    },
    [activeConversation, activePeer, callController, connected],
  );

  if (authLoading || !user) {
    return (
      <div className="p-12 text-center text-sm text-stone-500">
        Loading chat...
      </div>
    );
  }

  const visibleMessages = callHistoryOnly
    ? messages.filter((message) =>
        ["call", "missed_call", "rejected_call"].includes(message.message_type),
      )
    : messages;

  return (
    <div className="mx-auto flex h-[calc(100dvh-4rem)] max-w-7xl flex-col gap-4 overflow-hidden px-4 py-4 sm:px-6 md:flex-row">
      <aside
        className={`min-h-0 w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white md:flex md:w-80 md:flex-none ${
          activeId ? "hidden" : "flex flex-1"
        }`}
      >
        <StatusBar
          currentUserId={user.id}
          myStatuses={myStatuses}
          statusGroups={statusGroups}
          onCompose={() => setStatusComposerOpen(true)}
          onOpen={(userId, authorName, isOwn) =>
            void handleOpenStatuses(userId, authorName, isOwn)
          }
        />
        <ChannelNavigation compact />

        <div className="flex items-center justify-between gap-2 border-b border-stone-200 p-3">
          <div className="min-w-0">
            <h1 className="font-serif text-xl text-stone-900 truncate">
              Messages
            </h1>
            <p className="text-xs text-stone-500 flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connected ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                }`}
              />
              {connected ? "Connected" : "Reconnecting…"}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Notifications — icon only */}
            <button
              type="button"
              onClick={() => void togglePushNotifications()}
              disabled={notificationsLoading}
              aria-label={
                notificationsEnabled
                  ? "Disable notifications"
                  : "Enable notifications"
              }
              title={
                notificationsEnabled
                  ? "Disable notifications"
                  : "Enable notifications"
              }
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 disabled:opacity-50 transition"
            >
              {notificationsEnabled ? (
                <BellOff className="h-4 w-4" />
              ) : (
                <Bell className="h-4 w-4" />
              )}
            </button>

            {/* AI — icon only */}
            <button
              type="button"
              onClick={() => void handleStartAI()}
              disabled={startingAI}
              aria-label="Open EverGift Assistant"
              title="EverGift Assistant"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100 disabled:opacity-50 transition"
            >
              <Sparkles className="h-4 w-4" />
            </button>

            {/* New — icon only */}
            <button
              type="button"
              onClick={() => {
                setComposeOpen(true);
                setPeopleError(null);
              }}
              aria-label="Start new conversation"
              title="New conversation"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-stone-900 text-white hover:bg-stone-800 transition"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
        <MessageSearch
          conversations={conversations}
          currentUserId={user.id}
          conversationTitle={conversationTitle}
          onJump={(result) => void handleSearchResult(result)}
          onOpenChannel={(channelId, postId) =>
            router.push(
              `/channels/${encodeURIComponent(channelId)}?post_id=${encodeURIComponent(postId)}`,
            )
          }
        />
        <div className="min-h-32 flex-1 overflow-y-auto">
          {loadingConversations ? (
            <p className="p-4 text-sm text-stone-500">
              Loading conversations...
            </p>
          ) : conversations.length ? (
            conversations.map((conversation) => {
              const peer = conversation.participants.find(
                (participant) => participant.id !== user.id,
              );
              return (
                <button
                  key={conversation.id}
                  type="button"
                  onClick={() => void openConversation(conversation.id)}
                  className={`flex w-full items-start gap-3 border-b border-stone-100 px-4 py-3 text-left hover:bg-stone-50 ${
                    activeId === conversation.id ? "bg-rose-50/70" : ""
                  }`}
                >
                  <span className="relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-900">
                    {conversation.is_group ? (
                      <Users className="h-5 w-5" />
                    ) : peer?.is_ai ? (
                      <Sparkles className="h-5 w-5" />
                    ) : (
                      <MessageCircle className="h-5 w-5" />
                    )}
                    {!conversation.is_group &&
                      peer &&
                      onlineUsers.has(peer.id) && (
                        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" />
                      )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-stone-900">
                      {conversationTitle(conversation, user.id)}
                    </span>
                    <span className="mt-1 block truncate text-xs text-stone-500">
                      {conversation.last_message?.content ||
                        (conversation.last_message?.message_type === "image" ||
                        (conversation.last_message?.message_type ===
                          "broadcast" &&
                          conversation.last_message.media_content_type?.startsWith(
                            "image/",
                          ))
                          ? "Image"
                          : conversation.last_message?.message_type ===
                                "file" ||
                              (conversation.last_message?.message_type ===
                                "broadcast" &&
                                !!conversation.last_message.media_filename)
                            ? "File"
                            : conversation.last_message?.message_type ===
                                "broadcast"
                              ? "Announcement"
                              : conversation.last_message?.message_type ===
                                  "voice"
                                ? "Voice message"
                                : "No messages yet")}
                    </span>
                  </span>
                  {conversation.unread_count > 0 && (
                    <span className="rounded-full bg-rose-800 px-2 py-0.5 text-xs font-semibold text-white">
                      {conversation.unread_count}
                    </span>
                  )}
                </button>
              );
            })
          ) : (
            <div className="p-6 text-center">
              <MessageCircle className="mx-auto h-8 w-8 text-stone-300" />
              <p className="mt-2 text-sm font-medium text-stone-700">
                No conversations yet
              </p>
              <p className="mt-1 text-xs text-stone-500">
                Start a message with someone on EverGift.
              </p>
            </div>
          )}
        </div>
      </aside>

      <section
        className={`min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white ${
          activeId ? "flex" : "hidden md:flex"
        }`}
      >
        {activeConversation ? (
          <>
            <header className="flex items-center gap-3 border-b border-stone-200 px-4 py-3">
              <button
                type="button"
                aria-label="Back to conversations"
                onClick={() => {
                  if (!activeIdRef.current) return;
                  activeIdRef.current = null;
                  setActiveId(null);
                }}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-stone-700 hover:bg-stone-100 md:hidden"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-900">
                {activeConversation.is_group ? (
                  <Users className="h-4 w-4" />
                ) : activePeer?.is_ai ? (
                  <Sparkles className="h-4 w-4" />
                ) : (
                  <MessageCircle className="h-4 w-4" />
                )}
                {!activeConversation.is_group &&
                  activePeer &&
                  onlineUsers.has(activePeer.id) && (
                    <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500" />
                  )}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate font-serif text-lg text-stone-900">
                  {conversationTitle(activeConversation, user.id)}
                </h2>
                <p className="text-xs text-stone-500">
                  {activeTypingNames.length
                    ? `${activeTypingNames.join(", ")} ${activeTypingNames.length === 1 ? "is" : "are"} typing...`
                    : activePeer?.is_ai
                      ? "AI assistant"
                      : activeConversation.is_group
                        ? `${activeConversation.participants.length} members`
                        : activePeer && onlineUsers.has(activePeer.id)
                          ? "Online"
                          : activePeer?.last_seen_at
                            ? `Last seen ${new Date(activePeer.last_seen_at).toLocaleString()}`
                            : "Offline"}
                </p>
              </div>
              {activeConversation.is_group && (
                <button
                  type="button"
                  onClick={() => {
                    setMemberError(null);
                    setMemberQuery("");
                    setManageGroupOpen(true);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-300 px-2.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100"
                >
                  <UserPlus className="h-4 w-4" />
                  <span className="hidden sm:inline">Members</span>
                </button>
              )}
              {!activeConversation.is_group && !activePeer?.is_ai && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCallHistoryOnly((current) => !current)}
                    aria-label={
                      callHistoryOnly
                        ? "Show all messages"
                        : "Show call history"
                    }
                    aria-pressed={callHistoryOnly}
                    title={
                      callHistoryOnly ? "Show all messages" : "Call history"
                    }
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border text-stone-700 hover:bg-stone-100 ${callHistoryOnly ? "border-rose-300 bg-rose-50 text-rose-900" : "border-stone-300"}`}
                  >
                    <History className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCall("audio")}
                    disabled={!connected || Boolean(callController.call)}
                    aria-label="Start voice call"
                    title="Start voice call"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-100 disabled:opacity-40"
                  >
                    <Phone className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCall("video")}
                    disabled={!connected || Boolean(callController.call)}
                    aria-label="Start video call"
                    title="Start video call"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-100 disabled:opacity-40"
                  >
                    <Video className="h-4 w-4" />
                  </button>
                </div>
              )}
            </header>
            <div
              ref={messageListRef}
              onScroll={(event) => {
                if (event.currentTarget.scrollTop < 40)
                  void loadOlderMessages();
              }}
              className="flex-1 space-y-3 overflow-y-auto p-4"
            >
              {loadingOlder && (
                <p className="text-center text-xs text-stone-400">
                  Loading older messages...
                </p>
              )}
              {loadingMessages ? (
                <p className="text-center text-sm text-stone-500">
                  Loading messages...
                </p>
              ) : visibleMessages.length ? (
                visibleMessages.map((message, index) => {
                  const isMine = message.sender_id === user.id;
                  const isAdmin = activeConversation.participants.some(
                    (participant) =>
                      participant.id === user.id &&
                      participant.role === "admin",
                  );
                  const isDeleted = Boolean(message.deleted_at);
                  const canEdit =
                    isMine &&
                    !isDeleted &&
                    message.message_type === "text" &&
                    Date.now() - Date.parse(message.created_at) <=
                      15 * 60 * 1000;
                  const showSenderName =
                    activeConversation.is_group &&
                    (index === 0 ||
                      messages[index - 1].sender_id !== message.sender_id);
                  return (
                    <div
                      id={`message-${message.id}`}
                      key={message.id}
                      className={`flex items-end gap-2 ${isMine ? "justify-end" : "justify-start"}`}
                    >
                      {message.sender_is_ai && (
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-900">
                          <Sparkles className="h-4 w-4" />
                        </span>
                      )}
                      <article
                        className={`group relative max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm transition-shadow sm:max-w-[75%] ${
                          searchTargetId === message.id
                            ? "ring-2 ring-rose-400 ring-offset-2"
                            : ""
                        } ${
                          isMine
                            ? "bg-stone-900 text-white"
                            : "bg-stone-100 text-stone-900"
                        }`}
                      >
                        {showSenderName && (
                          <p
                            className={`mb-1 text-xs font-semibold ${isMine ? "text-rose-200" : "text-rose-800"}`}
                          >
                            {message.sender_name}
                          </p>
                        )}
                        {isDeleted ? (
                          <p
                            className={`italic ${isMine ? "text-stone-300" : "text-stone-500"}`}
                          >
                            This message was deleted
                          </p>
                        ) : (
                          <div>
                            {message.reply_to && (
                              <div
                                className={`mb-2 flex items-center gap-2 rounded-lg border-l-2 px-2 py-1.5 text-xs ${
                                  isMine
                                    ? "border-rose-200 bg-white/10 text-rose-50"
                                    : "border-rose-500 bg-white/70 text-stone-700"
                                }`}
                              >
                                {message.reply_to.media_thumbnail_url &&
                                  !message.reply_to.is_deleted && (
                                    <img
                                      src={message.reply_to.media_thumbnail_url}
                                      alt=""
                                      className="h-9 w-9 shrink-0 rounded object-cover"
                                    />
                                  )}
                                <span className="min-w-0">
                                  <span className="block truncate font-semibold">
                                    {message.reply_to.sender_name}
                                  </span>
                                  <span className="block truncate">
                                    {message.reply_to.snippet}
                                  </span>
                                </span>
                              </div>
                            )}
                            {message.message_type === "broadcast" && (
                              <span
                                className={`mb-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                  isMine
                                    ? "bg-white/15 text-rose-100"
                                    : "bg-rose-100 text-rose-900"
                                }`}
                              >
                                Announcement
                              </span>
                            )}
                            {message.message_type === "payment_request" && (
                              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-stone-900">
                                <div className="flex items-center justify-between gap-3">
                                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide">
                                    <DollarSign className="h-4 w-4" /> Payment
                                    request
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                      message.payment_status === "paid"
                                        ? "bg-emerald-100 text-emerald-800"
                                        : message.payment_status === "cancelled"
                                          ? "bg-stone-200 text-stone-700"
                                          : "bg-amber-200 text-amber-900"
                                    }`}
                                  >
                                    {message.payment_status || "pending"}
                                  </span>
                                </div>
                                <p className="mt-2 text-xl font-semibold">
                                  {formatPaymentAmount(
                                    message.payment_amount_cents,
                                    message.payment_currency,
                                  )}
                                </p>
                                {message.content && (
                                  <p className="mt-1 break-words text-xs">
                                    {message.content}
                                  </p>
                                )}
                                {!isMine &&
                                  message.payment_status === "pending" &&
                                  message.payment_checkout_url && (
                                    <a
                                      href={message.payment_checkout_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="mt-3 inline-flex w-full items-center justify-center rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-white hover:bg-stone-800"
                                    >
                                      Pay Now
                                    </a>
                                  )}
                              </div>
                            )}
                            {["call", "missed_call", "rejected_call"].includes(
                              message.message_type,
                            ) && (
                              <>
                                <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white/80 px-3 py-2 text-stone-800">
                                  {message.message_type === "call" ? (
                                    <Phone className="h-4 w-4 text-emerald-700" />
                                  ) : (
                                    <PhoneOff className="h-4 w-4 text-rose-700" />
                                  )}
                                  <span className="text-xs font-medium">
                                    {callHistoryLabel(message, isMine)}
                                  </span>
                                </div>
                                {message.message_type === "call" && (
                                  <CallTranscriptViewer
                                    callId={message.id}
                                    summaryStream={
                                      callSummaryStreams[message.id] || ""
                                    }
                                    refreshKey={transcriptRefreshKey}
                                  />
                                )}
                              </>
                            )}
                            {message.message_type === "voice" && (
                              <VoicePlayer
                                src={message.media_url}
                                durationSeconds={message.duration_seconds}
                                transcriptText={message.transcript_text}
                                onTranscribe={
                                  message.transcript_text === null
                                    ? () =>
                                        void handleVoiceTranscription(message)
                                    : undefined
                                }
                                transcribing={transcribingMessages.has(
                                  message.id,
                                )}
                              />
                            )}
                            {(message.message_type === "image" ||
                              (message.message_type === "broadcast" &&
                                message.media_content_type?.startsWith(
                                  "image/",
                                ))) &&
                              message.media_url && (
                                <a
                                  href={message.media_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <img
                                    src={message.media_url}
                                    alt={
                                      message.media_filename || "Shared image"
                                    }
                                    className="max-h-72 max-w-full rounded-lg object-contain"
                                  />
                                </a>
                              )}
                            {(message.message_type === "file" ||
                              (message.message_type === "broadcast" &&
                                message.media_filename &&
                                !message.media_content_type?.startsWith(
                                  "image/",
                                ))) &&
                              message.media_url && (
                                <a
                                  href={message.media_url}
                                  download={message.media_filename || undefined}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`inline-flex max-w-full items-center gap-2 break-all underline ${
                                    isMine ? "text-rose-100" : "text-rose-800"
                                  }`}
                                >
                                  <Paperclip className="h-4 w-4 shrink-0" />
                                  {message.media_filename || "Download file"}
                                </a>
                              )}
                            {(["image", "file"].includes(
                              message.message_type,
                            ) ||
                              (message.message_type === "broadcast" &&
                                !!message.media_key)) &&
                              !message.media_url && (
                                <p className="text-xs italic">
                                  Attachment unavailable. Storage may not be
                                  configured.
                                </p>
                              )}
                            {editingMessageId === message.id ? (
                              <div className="mt-2 space-y-2">
                                <textarea
                                  aria-label="Edit message"
                                  value={editDraft}
                                  onChange={(event) =>
                                    setEditDraft(event.target.value)
                                  }
                                  maxLength={10000}
                                  rows={3}
                                  className="w-full rounded-lg border border-stone-300 bg-white p-2 text-sm text-stone-900"
                                  autoFocus
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMessageId(null);
                                      setEditDraft("");
                                    }}
                                    className="rounded-lg px-2 py-1 text-xs"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={
                                      messageActionPending === message.id ||
                                      !editDraft.trim()
                                    }
                                    onClick={() =>
                                      void handleSaveEdit(message.id)
                                    }
                                    className="rounded-lg bg-rose-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                                  >
                                    Save
                                  </button>
                                </div>
                              </div>
                            ) : (
                              message.content &&
                              ["text", "broadcast"].includes(
                                message.message_type,
                              ) && (
                                <p className="whitespace-pre-wrap break-words">
                                  {message.content}
                                </p>
                              )
                            )}
                          </div>
                        )}
                        <time
                          dateTime={message.created_at}
                          className={`mt-1 block text-right text-[10px] ${isMine ? "text-stone-300" : "text-stone-500"}`}
                        >
                          {new Date(message.created_at).toLocaleTimeString([], {
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </time>
                        {message.edited_at && !isDeleted && (
                          <span className="mt-1 block text-right text-[10px] opacity-70">
                            edited
                          </span>
                        )}
                        {isMine && !isDeleted && (
                          <span
                            title={
                              readBy[activeConversation.id] &&
                              Date.parse(readBy[activeConversation.id]) >=
                                Date.parse(message.created_at)
                                ? "Read"
                                : "Sent"
                            }
                            className={`mt-0.5 flex justify-end ${
                              readBy[activeConversation.id] &&
                              Date.parse(readBy[activeConversation.id]) >=
                                Date.parse(message.created_at)
                                ? "text-rose-200"
                                : isMine
                                  ? "text-stone-300"
                                  : "text-stone-500"
                            }`}
                          >
                            {readBy[activeConversation.id] &&
                            Date.parse(readBy[activeConversation.id]) >=
                              Date.parse(message.created_at) ? (
                              <CheckCheck className="h-3.5 w-3.5" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                          </span>
                        )}
                        {!isDeleted && editingMessageId !== message.id && (
                          <div
                            className={`mt-2 flex items-center gap-1 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 ${
                              isMine ? "justify-end" : "justify-start"
                            }`}
                          >
                            <div className="relative">
                              <button
                                type="button"
                                aria-label={`React to ${message.sender_name}'s message`}
                                aria-expanded={
                                  reactionMenuMessageId === message.id
                                }
                                onClick={() =>
                                  setReactionMenuMessageId((current) =>
                                    current === message.id ? null : message.id,
                                  )
                                }
                                className={`rounded-lg p-1.5 ${
                                  isMine
                                    ? "text-rose-100 hover:bg-white/10"
                                    : "text-stone-500 hover:bg-stone-200"
                                }`}
                              >
                                <Smile className="h-4 w-4" />
                              </button>
                              {reactionMenuMessageId === message.id && (
                                <div className="absolute bottom-full right-0 z-20 mb-2 flex gap-1 rounded-xl border border-stone-200 bg-white p-2 text-stone-900 shadow-lg">
                                  {["❤️", "👍", "😂", "🎉", "😮", "🙏"].map(
                                    (emoji) => (
                                      <button
                                        key={emoji}
                                        type="button"
                                        aria-label={`React with ${emoji}`}
                                        onClick={() =>
                                          void handleToggleReaction(
                                            message.id,
                                            emoji,
                                          )
                                        }
                                        className="rounded-lg p-1 text-lg hover:bg-stone-100"
                                      >
                                        {emoji}
                                      </button>
                                    ),
                                  )}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              aria-label={`Reply to ${message.sender_name}`}
                              onClick={() => {
                                setReplyTarget(message);
                                setReactionMenuMessageId(null);
                              }}
                              className={`rounded-lg p-1.5 ${
                                isMine
                                  ? "text-rose-100 hover:bg-white/10"
                                  : "text-stone-500 hover:bg-stone-200"
                              }`}
                            >
                              <MessageSquareReply className="h-4 w-4" />
                            </button>
                            <div className="relative">
                              <button
                                type="button"
                                aria-label="More message actions"
                                aria-expanded={
                                  messageActionMenuId === message.id
                                }
                                onClick={() =>
                                  setMessageActionMenuId((current) =>
                                    current === message.id ? null : message.id,
                                  )
                                }
                                className={`rounded-lg p-1.5 ${
                                  isMine
                                    ? "text-rose-100 hover:bg-white/10"
                                    : "text-stone-500 hover:bg-stone-200"
                                }`}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                              {messageActionMenuId === message.id && (
                                <div className="absolute bottom-full right-0 z-30 mb-2 min-w-44 rounded-xl border border-stone-200 bg-white p-1.5 text-stone-900 shadow-lg">
                                  {canEdit && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingMessageId(message.id);
                                        setEditDraft(message.content || "");
                                        setMessageActionMenuId(null);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-stone-100"
                                    >
                                      <Pencil className="h-3.5 w-3.5" /> Edit
                                      message
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={
                                      messageActionPending === message.id
                                    }
                                    onClick={() =>
                                      void handleDeleteMessage(
                                        message.id,
                                        false,
                                      )
                                    }
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-stone-100 disabled:opacity-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" /> Delete
                                    for me
                                  </button>
                                  {(isMine || isAdmin) && (
                                    <button
                                      type="button"
                                      disabled={
                                        messageActionPending === message.id
                                      }
                                      onClick={() =>
                                        void handleDeleteMessage(
                                          message.id,
                                          true,
                                        )
                                      }
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" /> Delete
                                      for everyone
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                        {isDeleted && (
                          <div className="mt-2 flex justify-end gap-2">
                            {(isMine || isAdmin) && (
                              <button
                                type="button"
                                disabled={messageActionPending === message.id}
                                onClick={() =>
                                  void handleRestoreMessage(message.id)
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs hover:bg-white/10 disabled:opacity-50 ${
                                  isMine ? "text-rose-100" : "text-rose-800"
                                }`}
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Restore
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={messageActionPending === message.id}
                              onClick={() =>
                                void handleDeleteMessage(message.id, false)
                              }
                              className={`rounded-lg px-2 py-1 text-xs hover:bg-white/10 disabled:opacity-50 ${
                                isMine ? "text-rose-100" : "text-stone-700"
                              }`}
                            >
                              Delete for me
                            </button>
                          </div>
                        )}
                        {message.reactions.length > 0 && !isDeleted && (
                          <div
                            className={`mt-1 flex flex-wrap gap-1 ${isMine ? "justify-end" : "justify-start"}`}
                          >
                            {message.reactions.map((reaction) => (
                              <button
                                key={reaction.emoji}
                                type="button"
                                aria-label={`${reaction.emoji}, ${reaction.count} reactions`}
                                title={`${reaction.count} reaction${reaction.count === 1 ? "" : "s"}`}
                                onClick={() =>
                                  void handleToggleReaction(
                                    message.id,
                                    reaction.emoji,
                                  )
                                }
                                className={`rounded-full border px-2 py-0.5 text-xs ${
                                  reaction.user_reacted
                                    ? "border-rose-300 bg-rose-100 text-rose-900"
                                    : "border-stone-300 bg-white/80 text-stone-700 hover:bg-stone-100"
                                }`}
                              >
                                {reaction.emoji} {reaction.count}
                              </button>
                            ))}
                          </div>
                        )}
                      </article>
                    </div>
                  );
                })
              ) : (
                <p className="pt-8 text-center text-sm text-stone-500">
                  {callHistoryOnly
                    ? "No call history in this conversation yet."
                    : "Send the first message to get started."}
                </p>
              )}
              {activeId && aiStreaming[activeId] !== undefined && (
                <div className="flex items-end gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-900">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <article className="max-w-[82%] rounded-2xl bg-rose-50 px-3.5 py-2.5 text-sm text-stone-900 sm:max-w-[75%]">
                    <p className="whitespace-pre-wrap break-words">
                      {aiStreaming[activeId] || "Thinking"}
                      <span className="ml-1 inline-block animate-pulse text-rose-800">
                        ▍
                      </span>
                    </p>
                  </article>
                </div>
              )}
            </div>
            {contactShareOpen && (
              <form
                onSubmit={(event) => void handleShareContact(event)}
                className="border-t border-stone-200 bg-stone-50 px-3 py-3 sm:px-4"
              >
                <div className="mx-auto max-w-3xl rounded-xl border border-stone-200 bg-white p-3">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-stone-900">
                      Share a contact
                    </p>
                    <button
                      type="button"
                      onClick={() => setContactShareOpen(false)}
                      className="rounded-lg p-1 text-stone-500 hover:bg-stone-100"
                      aria-label="Close contact sharing"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      required
                      value={contactName}
                      onChange={(event) => setContactName(event.target.value)}
                      placeholder="Contact name"
                      className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                    <input
                      value={contactPhone}
                      onChange={(event) => setContactPhone(event.target.value)}
                      placeholder="Phone number"
                      type="tel"
                      className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                    <input
                      value={contactEmail}
                      onChange={(event) => setContactEmail(event.target.value)}
                      placeholder="Email address"
                      type="email"
                      className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={
                      sending ||
                      !contactName.trim() ||
                      (!contactPhone.trim() && !contactEmail.trim())
                    }
                    className="mt-2 rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Share contact card
                  </button>
                </div>
              </form>
            )}
            <form
              onSubmit={handleSend}
              className="
    border-t border-stone-200/80
    bg-white/85 backdrop-blur-xl
    px-3 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]
    sm:px-4 sm:pt-3.5 sm:pb-[calc(env(safe-area-inset-bottom)+1rem)]
  "
            >
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(event) => void handleFileSelected(event)}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(event) => void handleFileSelected(event)}
              />

              {/* Reply preview */}
              {replyTarget && (
                <div className="mb-2.5 flex items-center justify-between gap-3 rounded-2xl border border-rose-200/80 bg-rose-50/70 px-3 py-2.5">
                  <div className="min-w-0 flex-1 border-l-2 border-rose-500 pl-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-800">
                      Replying to {replyTarget.sender_name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-stone-600">
                      {replyTarget.content ||
                        replyTarget.media_filename ||
                        (replyTarget.message_type === "voice"
                          ? "Voice message"
                          : replyTarget.message_type === "image"
                            ? "Image"
                            : replyTarget.message_type === "file"
                              ? "File"
                              : "Message")}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Cancel reply"
                    onClick={() => setReplyTarget(null)}
                    className="shrink-0 rounded-full p-1.5 text-stone-500 transition hover:bg-rose-100 hover:text-rose-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Composer row */}
              <div className="flex items-end gap-2">
                {/* Left action tray — ghost circle buttons */}

                {/* WHATSAPP STYLE ATTACHMENT BUTTON */}

                <div className="flex items-center gap-1">
                  {!activePeer?.is_ai && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShareMenuOpen(true)}
                        disabled={sending}
                        aria-label="Open sharing options"
                        className="flex h-10 w-10 items-center justify-center rounded-full text-stone-600 transition hover:bg-stone-100 active:scale-95 disabled:opacity-40"
                      >
                        <Plus className="h-6 w-6" />
                      </button>
                    </>
                  )}
                </div>

                {/* THE PILL — input + emoji inside one rounded container */}
                <div
                  className="
                          relative flex flex-1 items-end
                          rounded-3xl border border-stone-200 bg-white
                          shadow-sm
                          transition-all
                          focus-within:border-rose-300 focus-within:ring-4 focus-within:ring-rose-100
                        "
                >
                  <textarea
                    value={draft}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      if (
                        activeId &&
                        Date.now() - lastTypingSentAtRef.current > 1200
                      ) {
                        sendEvent({
                          type: "typing",
                          conversation_id: activeId,
                        });
                        lastTypingSentAtRef.current = Date.now();
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    maxLength={10000}
                    rows={1}
                    placeholder={
                      activePeer?.is_ai ? "Ask EverGift Assistant…" : "Message"
                    }
                    className="flex-1 resize-none bg-transparent
                            min-h-[2.75rem] max-h-40
                            px-4 py-3
                            text-sm text-stone-900 placeholder-stone-400
                            focus:outline-none
                            rounded-3xl
                          "
                  />

                  {/* Live typing dot */}
                  {draft.trim().length > 0 && (
                    <span
                      className="pointer-events-none absolute right-12 top-1/2 -translate-y-1/2 h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse"
                      aria-hidden
                    />
                  )}

                  {/* Emoji button inside the pill, right side */}
                  <div className="relative pb-1.5 pr-1.5">
                    <button
                      type="button"
                      onClick={() => setEmojiOpen((open) => !open)}
                      aria-label="Add emoji"
                      aria-expanded={emojiOpen}
                      title="Emoji"
                      className="
                              inline-flex h-9 w-9 shrink-0 items-center justify-center
                              rounded-full text-stone-500
                              transition-all
                              hover:bg-stone-100 hover:text-stone-800
                              active:scale-95
                            "
                    >
                      <Smile className="h-5 w-5" />
                    </button>

                    {emojiOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-10"
                          onClick={() => setEmojiOpen(false)}
                          aria-hidden
                        />
                        <div className="absolute bottom-full right-0 z-20 mb-2 w-64 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xl shadow-stone-900/10">
                          <div className="border-b border-stone-100 px-3 py-2">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                              Frequently used
                            </p>
                          </div>
                          <div className="grid grid-cols-6 gap-0.5 p-2">
                            {[
                              "😊",
                              "😂",
                              "😍",
                              "🎉",
                              "❤️",
                              "👍",
                              "🙏",
                              "🔥",
                              "💍",
                              "🥂",
                              "🌸",
                              "✨",
                            ].map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                aria-label={`Add ${emoji}`}
                                onClick={() => {
                                  setDraft((current) => `${current}${emoji}`);
                                  setEmojiOpen(false);
                                }}
                                className="rounded-lg p-1.5 text-xl transition hover:bg-stone-100"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Send / mic slot */}
                {draft.trim().length > 0 ? (
                  <button
                    type="submit"
                    disabled={sending}
                    aria-label="Send message"
                    title="Send"
                    className="
          inline-flex h-11 w-11 shrink-0 items-center justify-center
          rounded-full bg-gradient-to-br from-rose-600 to-rose-700
          text-white shadow-sm shadow-rose-900/20
          transition-all
          hover:-translate-y-0.5 hover:from-rose-700 hover:to-rose-800 hover:shadow-md
          active:translate-y-0 active:scale-95
          disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none
        "
                  >
                    <Send className="h-5 w-5" />
                  </button>
                ) : !activePeer?.is_ai ? (
                  <div className="shrink-0">
                    <VoiceRecorder
                      disabled={sending || !activeId}
                      onSend={handleVoiceMessage}
                    />
                  </div>
                ) : (
                  <button
                    type="submit"
                    disabled
                    aria-label="Send message"
                    title="Send"
                    className="
          inline-flex h-11 w-11 shrink-0 items-center justify-center
          rounded-full bg-stone-200 text-stone-400 cursor-not-allowed
        "
                  >
                    <Send className="h-5 w-5" />
                  </button>
                )}
              </div>
            </form>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <MessageCircle className="h-10 w-10 text-stone-300" />
            <h2 className="mt-3 font-serif text-xl text-stone-900">
              Your EverGift conversations
            </h2>
            <p className="mt-1 max-w-sm text-sm text-stone-500">
              Choose a conversation or start a new message.
            </p>
          </div>
        )}
      </section>

      {(error || connectionError) && (
        <div className="fixed bottom-4 left-4 right-4 z-40 mx-auto max-w-xl rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-lg">
          {error || connectionError}
          <button
            type="button"
            onClick={() => setError(null)}
            className="ml-3 font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {callController.call?.phase === "incoming" && (
        <CallModal
          call={callController.call}
          busy={callAccepting}
          onAccept={() => void acceptCall()}
          onReject={callController.rejectCall}
        />
      )}
      {callController.call && callController.call.phase !== "incoming" && (
        <CallOverlay
          call={callController.call}
          localStream={callController.localStream}
          remoteStream={callController.remoteStream}
          muted={callController.muted}
          cameraEnabled={callController.cameraEnabled}
          tabBackgrounded={callController.tabBackgrounded}
          recordingState={callRecording.state}
          onHangUp={() => void hangUpCall()}
          onToggleMute={callController.toggleMute}
          onToggleCamera={callController.toggleCamera}
          onRequestRecording={callRecording.requestConsent}
          onConfirmRecordingConsent={() => void callRecording.confirmConsent()}
          onDeclineRecordingConsent={() => void callRecording.declineConsent()}
          onStopRecording={() => void callRecording.stopRecording()}
        />
      )}

      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-3 backdrop-blur-xs sm:p-4">
          <form
            onSubmit={handleCreateConversation}
            className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-stone-200 bg-[#FAF8F5] p-5 shadow-2xl sm:p-6"
          >
            <button
              type="button"
              onClick={() => setComposeOpen(false)}
              aria-label="Close new conversation"
              className="absolute right-4 top-4 rounded-full p-1.5 text-stone-500 hover:bg-stone-200"
            >
              <X className="h-5 w-5" />
            </button>
            <h2 className="pr-10 font-serif text-2xl text-stone-900">
              New conversation
            </h2>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsGroup(false);
                  setSelectedUserIds((previous) => previous.slice(0, 1));
                }}
                className={`rounded-full px-3.5 py-2 text-sm font-medium ${
                  !isGroup
                    ? "bg-stone-900 text-white"
                    : "border border-stone-300 bg-white text-stone-700"
                }`}
              >
                Direct
              </button>
              <button
                type="button"
                onClick={() => setIsGroup(true)}
                className={`rounded-full px-3.5 py-2 text-sm font-medium ${
                  isGroup
                    ? "bg-stone-900 text-white"
                    : "border border-stone-300 bg-white text-stone-700"
                }`}
              >
                Group
              </button>
            </div>
            {isGroup && (
              <label className="mt-4 block text-xs font-semibold uppercase tracking-wider text-stone-700">
                Group name *
                <input
                  value={groupName}
                  onChange={(event) => setGroupName(event.target.value)}
                  maxLength={120}
                  required
                  placeholder="Wedding party"
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal"
                />
              </label>
            )}
            <label className="mt-4 block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Find people
              <input
                value={userQuery}
                onChange={(event) => {
                  setUserQuery(event.target.value);
                  setPeopleError(null);
                }}
                placeholder="Search by name or email"
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal"
              />
            </label>
            <div className="mt-3 max-h-56 overflow-y-auto rounded-xl border border-stone-200 bg-white">
              {users.length ? (
                users.map((person) => (
                  <label
                    key={person.id}
                    className="flex cursor-pointer items-center gap-3 border-b border-stone-100 px-3.5 py-3 last:border-b-0 hover:bg-stone-50"
                  >
                    <input
                      type={isGroup ? "checkbox" : "radio"}
                      name="chat-user"
                      checked={selectedUserIds.includes(person.id)}
                      onChange={() => toggleSelectedUser(person.id)}
                    />
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-100 text-xs font-semibold text-rose-900">
                      {person.full_name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 truncate text-sm text-stone-800">
                      {person.full_name}
                    </span>
                  </label>
                ))
              ) : (
                <p className="p-4 text-sm text-stone-500">
                  {userQuery.trim().length < 2
                    ? "Enter at least 2 characters to search."
                    : "No users found."}
                </p>
              )}
            </div>
            <div className="mt-4 rounded-xl border border-stone-200 bg-white p-3.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-stone-700">
                Invite by mobile number
              </p>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phoneInvite}
                onChange={(event) => setPhoneInvite(event.target.value)}
                placeholder="+91 98765 43210"
                className="mt-2 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={inviteByPhone}
                  disabled={phoneInvite.replace(/[^0-9]/g, "").length < 7}
                  className="rounded-lg bg-[#075E54] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  WhatsApp invite
                </button>
                <a
                  href={
                    phoneInvite.trim()
                      ? `sms:${phoneInvite.trim()}?body=${encodeURIComponent(`Join me on EverGift: ${typeof window !== "undefined" ? window.location.origin : ""}/signup`)}`
                      : undefined
                  }
                  className={`rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold ${phoneInvite.trim() ? "text-stone-700" : "pointer-events-none text-stone-300"}`}
                >
                  SMS invite
                </a>
                <a
                  href={
                    phoneInvite.trim() ? `tel:${phoneInvite.trim()}` : undefined
                  }
                  className={`rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold ${phoneInvite.trim() ? "text-stone-700" : "pointer-events-none text-stone-300"}`}
                >
                  Call number
                </a>
              </div>
              <p className="mt-2 text-[11px] text-stone-500">
                Invites open your phone's WhatsApp/SMS app. After the person
                registers, find them by name or email to start an in-app chat
                and voice/video calls.
              </p>
            </div>
            {peopleError && (
              <p className="mt-3 text-sm text-rose-800">{peopleError}</p>
            )}
            <button
              type="submit"
              disabled={
                creating ||
                !selectedUserIds.length ||
                (isGroup && !groupName.trim())
              }
              className="mt-5 w-full rounded-xl bg-stone-900 px-4 py-3 text-sm font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {creating
                ? "Creating..."
                : isGroup
                  ? "Create group"
                  : "Start conversation"}
            </button>
          </form>
        </div>
      )}
      {manageGroupOpen && activeConversation?.is_group && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-3 pb-[env(safe-area-inset-bottom)] backdrop-blur-xs sm:p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="group-members-heading"
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-stone-200 bg-[#FAF8F5] p-5 shadow-2xl sm:p-6"
          >
            <header className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="group-members-heading"
                  className="font-serif text-2xl text-stone-900"
                >
                  Group members
                </h2>
                <p className="mt-1 text-sm text-stone-500">
                  {activeConversation.name} ·{" "}
                  {activeConversation.participants.length} members
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManageGroupOpen(false)}
                aria-label="Close group members"
                className="rounded-full p-1.5 text-stone-500 hover:bg-stone-200"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <label className="mt-5 block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Add people
              <input
                value={memberQuery}
                onChange={(event) => {
                  setMemberQuery(event.target.value);
                  setMemberError(null);
                }}
                placeholder="Search by name or email"
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal"
              />
            </label>
            {memberQuery.trim().length < 2 ? (
              <p className="mt-2 text-xs text-stone-500">
                Enter at least 2 characters to search.
              </p>
            ) : availableMemberUsers.length ? (
              <div className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-stone-200 bg-white">
                {availableMemberUsers.map((person) => (
                  <div
                    key={person.id}
                    className="flex items-center justify-between gap-3 border-b border-stone-100 px-3 py-2 last:border-b-0"
                  >
                    <span className="min-w-0 truncate text-sm text-stone-800">
                      {person.full_name}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleAddGroupMember(person.id)}
                      disabled={memberActionUserId !== null}
                      className="shrink-0 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
                    >
                      {memberActionUserId === person.id ? "Adding..." : "Add"}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-stone-500">
                No new people found.
              </p>
            )}

            <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wider text-stone-700">
              Current members
            </h3>
            <div className="rounded-xl border border-stone-200 bg-white">
              {activeConversation.participants.map((participant) => {
                const isSelf = participant.id === user.id;
                const canRemove = isSelf || participant.role === "admin";
                return (
                  <div
                    key={participant.id}
                    className="flex items-center justify-between gap-3 border-b border-stone-100 px-3 py-2.5 last:border-b-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-stone-800">
                        {participant.full_name}
                        {isSelf ? " (you)" : ""}
                      </p>
                      <p className="text-xs text-stone-500">
                        {participant.role}
                      </p>
                    </div>
                    {canRemove && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleRemoveGroupMember(participant.id)
                        }
                        disabled={memberActionUserId !== null}
                        aria-label={
                          isSelf
                            ? "Leave group"
                            : `Remove ${participant.full_name}`
                        }
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                      >
                        {isSelf ? (
                          <LogOut className="h-3.5 w-3.5" />
                        ) : (
                          <UserRoundX className="h-3.5 w-3.5" />
                        )}
                        {memberActionUserId === participant.id
                          ? "Working..."
                          : isSelf
                            ? "Leave"
                            : "Remove"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {memberError && (
              <p className="mt-3 text-sm text-rose-800">{memberError}</p>
            )}
          </section>
        </div>
      )}
      {paymentOpen && activeId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-3 pb-[env(safe-area-inset-bottom)] backdrop-blur-xs sm:p-4">
          <form
            onSubmit={handlePaymentRequestSubmit}
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-stone-200 bg-[#FAF8F5] p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-serif text-2xl text-stone-900">
                  Request a payment
                </h2>
                <p className="mt-1 text-sm text-stone-500">
                  The recipient will pay through Stripe Checkout.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPaymentOpen(false);
                  setPaymentError(null);
                }}
                aria-label="Close payment request"
                className="rounded-full p-1.5 text-stone-500 hover:bg-stone-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="mt-5 block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Amount
              <input
                type="number"
                min="0.01"
                max="1000000"
                step="0.01"
                required
                value={paymentAmount}
                onChange={(event) => setPaymentAmount(event.target.value)}
                placeholder="25.00"
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal"
              />
            </label>
            <p className="mt-1 text-xs text-stone-500">
              Uses the checkout currency configured for EverGift.
            </p>
            <label className="mt-4 block text-xs font-semibold uppercase tracking-wider text-stone-700">
              Description
              <textarea
                value={paymentDescription}
                onChange={(event) => setPaymentDescription(event.target.value)}
                maxLength={500}
                required
                rows={3}
                placeholder="What is this payment for?"
                className="mt-1 w-full resize-y rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal"
              />
            </label>
            {paymentError && (
              <p className="mt-3 text-sm text-rose-800">{paymentError}</p>
            )}
            <button
              type="submit"
              disabled={
                paymentSubmitting ||
                !paymentAmount ||
                !paymentDescription.trim()
              }
              className="mt-5 w-full rounded-xl bg-stone-900 px-4 py-3 text-sm font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {paymentSubmitting
                ? "Creating secure link..."
                : "Create payment request"}
            </button>
          </form>
        </div>
      )}
      {statusComposerOpen && (
        <StatusComposer
          onClose={() => setStatusComposerOpen(false)}
          onCreated={handleStatusCreated}
        />
      )}
      {statusViewer && (
        <StatusViewer
          statuses={statusViewer.statuses}
          authorName={statusViewer.authorName}
          isOwn={statusViewer.isOwn}
          onClose={handleStatusViewerClose}
          onViewed={handleStatusViewed}
          onDelete={handleStatusDeleted}
        />
      )}
      {shareMenuOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={(event) => {
              // Close only when the actual backdrop is clicked.
              if (event.target === event.currentTarget) {
                setShareMenuOpen(false);
              }
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="attachment-title"
              className="max-h-[85dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[28px] border border-stone-200 bg-[#F7F8FA] px-4 pt-3 pb-[max(24px,env(safe-area-inset-bottom))] shadow-2xl animate-in slide-in-from-bottom-5 fade-in duration-200 motion-reduce:animate-none sm:max-h-[min(80dvh,600px)] sm:rounded-3xl sm:px-7 sm:py-7"
            >
              {/* Mobile drag handle */}
              <div className="mx-auto mb-5 h-1.5 w-10 rounded-full bg-stone-300 sm:hidden" />

              {/* Header */}
              <div className="mb-7">
                <h3
                  id="attachment-title"
                  className="text-lg font-semibold tracking-tight text-stone-900"
                >
                  Share
                </h3>
                <p className="mt-1 text-xs text-stone-500">
                  Choose an attachment type
                </p>
              </div>

              {/* WhatsApp-style attachment options */}
              <div className="grid grid-cols-3 gap-x-2 gap-y-7 sm:gap-x-5 sm:gap-y-9">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setShareMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="group flex min-w-0 flex-col items-center gap-2.5 disabled:opacity-40"
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#E8E4FF] text-[#7560CE] shadow-sm transition duration-200 group-hover:scale-105 group-active:scale-95 sm:h-16 sm:w-16">
                    <Paperclip className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="text-xs font-medium text-stone-700">
                    Document
                  </span>
                </button>

                <button
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setShareMenuOpen(false);
                    cameraInputRef.current?.click();
                  }}
                  className="group flex min-w-0 flex-col items-center gap-2.5 disabled:opacity-40"
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#FCE4D8] text-[#E07845] shadow-sm transition duration-200 group-hover:scale-105 group-active:scale-95 sm:h-16 sm:w-16">
                    <Camera className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="text-xs font-medium text-stone-700">
                    Camera
                  </span>
                </button>

                <button
                  type="button"
                  disabled={sharingLocation || sending}
                  onClick={() => {
                    setShareMenuOpen(false);
                    void handleShareLocation();
                  }}
                  className="group flex min-w-0 flex-col items-center gap-2.5 disabled:opacity-40"
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DCEBFF] text-[#4285D4] shadow-sm transition duration-200 group-hover:scale-105 group-active:scale-95 sm:h-16 sm:w-16">
                    <MapPin className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="text-xs font-medium text-stone-700">
                    Location
                  </span>
                </button>

                <button
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setShareMenuOpen(false);
                    setContactShareOpen(true);
                  }}
                  className="group flex min-w-0 flex-col items-center gap-2.5 disabled:opacity-40"
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DDF5E7] text-[#239B62] shadow-sm transition duration-200 group-hover:scale-105 group-active:scale-95 sm:h-16 sm:w-16">
                    <UserPlus className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="text-xs font-medium text-stone-700">
                    Contact
                  </span>
                </button>

                <button
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setShareMenuOpen(false);
                    setPaymentAmount("");
                    setPaymentDescription("");
                    setPaymentError(null);
                    setPaymentOpen(true);
                  }}
                  className="group flex min-w-0 flex-col items-center gap-2.5 disabled:opacity-40"
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DDF2E8] text-[#16865B] shadow-sm transition duration-200 group-hover:scale-105 group-active:scale-95 sm:h-16 sm:w-16">
                    <DollarSign className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="text-xs font-medium text-stone-700">
                    Payment
                  </span>
                </button>
              </div>

              <div className="mt-7 border-t border-stone-200 pt-4 text-center">
                <p className="text-[11px] text-stone-400">
                  Share files, photos, contacts and more
                </p>
              </div>
            </section>
          </div>,
          document.body,
        )}
    </div>
  );
}
