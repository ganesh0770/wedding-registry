"use client";

import { ApiError } from "@/lib/api";
import { ChatConversation } from "@/lib/chat-api";
import { SearchOptions, SearchResult, searchGlobally, searchMessages } from "@/lib/search-api";
import { ChevronDown, LoaderCircle, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

const SEARCH_PAGE_SIZE = 10;

interface MessageSearchProps {
  conversations: ChatConversation[];
  currentUserId: string;
  onJump: (result: SearchResult) => void;
  onOpenChannel: (channelId: string, postId: string) => void;
  conversationTitle: (conversation: ChatConversation, currentUserId: string) => string;
}

function formatResultDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(value));
}

function HighlightedText({ value }: { value: string }) {
  const pieces = value.split(/(<mark>|<\/mark>)/g);
  let highlighted = false;
  return (
    <>
      {pieces.map((piece, index) => {
        if (piece === "<mark>") {
          highlighted = true;
          return null;
        }
        if (piece === "</mark>") {
          highlighted = false;
          return null;
        }
        return highlighted ? (
          <mark key={index} className="rounded bg-amber-200 px-0.5 text-stone-900">{piece}</mark>
        ) : (
          <span key={index}>{piece}</span>
        );
      })}
    </>
  );
}

export default function MessageSearch({
  conversations,
  currentUserId,
  onJump,
  onOpenChannel,
  conversationTitle,
}: MessageSearchProps) {
  const [query, setQuery] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [senderId, setSenderId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const requestId = useRef(0);

  const senders = useMemo(() => {
    const unique = new Map<string, string>();
    for (const conversation of conversations) {
      for (const participant of conversation.participants) unique.set(participant.id, participant.full_name);
    }
    return [...unique.entries()].sort((left, right) => left[1].localeCompare(right[1]));
  }, [conversations]);

  const options = useMemo<SearchOptions>(() => {
    const from = fromDate ? `${fromDate}T00:00:00Z` : undefined;
    const to = toDate ? `${toDate}T23:59:59.999Z` : undefined;
    return {
      q: query.trim(),
      conversation_id: conversationId || undefined,
      sender_id: senderId || undefined,
      from,
      to,
      limit: SEARCH_PAGE_SIZE,
    };
  }, [conversationId, fromDate, query, senderId, toDate]);

  useEffect(() => {
    const id = ++requestId.current;
    setResults([]);
    setError("");
    setOffset(0);
    setHasMore(false);
    if (options.q.length < 2) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = window.setTimeout(() => {
      const request = options.conversation_id ? searchMessages(options) : searchGlobally(options);
      void request
        .then((page) => {
          if (requestId.current !== id) return;
          setResults(page);
          setOffset(page.length);
          setHasMore(page.length === SEARCH_PAGE_SIZE);
        })
        .catch((err) => {
          if (requestId.current !== id) return;
          setError(err instanceof ApiError ? err.message : "Could not search messages.");
        })
        .finally(() => {
          if (requestId.current === id) setLoading(false);
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [options]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const pageOptions = { ...options, offset };
      const page = options.conversation_id
        ? await searchMessages(pageOptions)
        : await searchGlobally(pageOptions);
      setResults((current) => [...current, ...page]);
      setOffset((current) => current + page.length);
      setHasMore(page.length === SEARCH_PAGE_SIZE);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load more search results.");
    } finally {
      setLoadingMore(false);
    }
  };

  const clearSearch = () => {
    setQuery("");
    setResults([]);
    setError("");
  };

  return (
    <section className="border-b border-stone-200 p-3" aria-label="Message search">
      <label className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 focus-within:border-rose-300">
        <Search className="h-4 w-4 shrink-0 text-stone-400" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search messages"
          aria-label="Search messages"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-stone-400"
        />
        {loading ? (
          <LoaderCircle className="h-4 w-4 animate-spin text-stone-400" aria-label="Searching" />
        ) : query ? (
          <button type="button" onClick={clearSearch} aria-label="Clear search" className="text-stone-400 hover:text-stone-700">
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </label>

      <details className="group mt-2">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-stone-500 hover:text-stone-800">
          Search filters <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="col-span-2 text-xs text-stone-500">
            Conversation
            <select
              value={conversationId}
              onChange={(event) => setConversationId(event.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-sm text-stone-800"
            >
              <option value="">All conversations and channels</option>
              {conversations.map((conversation) => (
                <option key={conversation.id} value={conversation.id}>
                  {conversationTitle(conversation, currentUserId)}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 text-xs text-stone-500">
            Sender
            <select
              value={senderId}
              onChange={(event) => setSenderId(event.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-sm text-stone-800"
            >
              <option value="">Any sender</option>
              {senders.map(([id, name]) => (
                <option key={id} value={id}>{id === currentUserId ? "You" : name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-stone-500">
            From
            <input
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
              className="mt-1 w-full min-w-0 rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-sm text-stone-800"
            />
          </label>
          <label className="text-xs text-stone-500">
            To
            <input
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
              className="mt-1 w-full min-w-0 rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-sm text-stone-800"
            />
          </label>
        </div>
      </details>

      {options.q.length === 1 && <p className="mt-2 text-xs text-stone-400">Enter at least 2 characters.</p>}
      {error && <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p>}
      {options.q.length >= 2 && !loading && !error && results.length === 0 && (
        <p className="mt-2 text-xs text-stone-500">No matching messages.</p>
      )}
      {results.length > 0 && (
        <div className="mt-2 max-h-72 space-y-1 overflow-y-auto" aria-live="polite">
          {results.map((result) => {
            const conversation = conversations.find((item) => item.id === result.conversation_id);
            const context =
              result.kind === "channel_post"
                ? result.channel_name || "Channel post"
                : conversation
                  ? conversationTitle(conversation, currentUserId)
                  : result.conversation_name || "Conversation";
            return (
              <button
                type="button"
                key={`${result.kind}:${result.id}`}
                onClick={() => {
                  if (result.kind === "channel_post" && result.channel_id) onOpenChannel(result.channel_id, result.id);
                  else onJump(result);
                }}
                className="block w-full rounded-lg px-2.5 py-2 text-left hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-400"
              >
                <span className="flex items-center justify-between gap-2 text-[11px] text-stone-500">
                  <span className="truncate font-medium text-stone-700">{context}</span>
                  <span className="shrink-0">{formatResultDate(result.created_at)}</span>
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-stone-500">
                  {result.kind === "channel_post" ? "Post" : result.kind === "call_transcript" ? "Call transcript" : result.sender_name}
                  {result.media_filename ? ` · ${result.media_filename}` : ""}
                </span>
                <span className="mt-1 block line-clamp-2 text-xs text-stone-700">
                  <HighlightedText value={result.highlight} />
                </span>
              </button>
            );
          })}
          {hasMore && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              className="w-full rounded-lg px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
            >
              {loadingMore ? "Loading..." : "Load more results"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
