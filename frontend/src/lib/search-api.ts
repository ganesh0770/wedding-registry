import { apiFetch } from "@/lib/api";
import { ChatMessage } from "@/lib/chat-api";

export interface SearchResult {
  kind: "message" | "call_transcript" | "channel_post";
  id: string;
  conversation_id: string | null;
  channel_id: string | null;
  sender_id: string;
  sender_name: string;
  conversation_name: string | null;
  channel_name: string | null;
  created_at: string;
  highlight: string;
  media_filename: string | null;
  message: ChatMessage | null;
}

export interface SearchOptions {
  q: string;
  conversation_id?: string;
  sender_id?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

function searchParams(options: SearchOptions) {
  const params = new URLSearchParams({ q: options.q });
  for (const key of ["conversation_id", "sender_id", "from", "to", "limit", "offset"] as const) {
    const value = options[key];
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return params;
}

export function searchMessages(options: SearchOptions) {
  return apiFetch<SearchResult[]>(`/search/messages?${searchParams(options)}`);
}

export function searchGlobally(options: SearchOptions) {
  return apiFetch<SearchResult[]>(`/search/global?${searchParams(options)}`);
}
