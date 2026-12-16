import { apiFetch } from "@/lib/api";

export interface RecordingConsentResult {
  call_id: string;
  granted: boolean;
  consented_user_ids: string[];
  all_consented: boolean;
  requested_by_user_id: string | null;
}

export interface RecordingSession {
  id: string;
  call_message_id: string;
  status: "recording" | "processing" | "ready" | "transcription_failed" | "upload_failed" | "cancelled";
  media_url: string | null;
  content_type: string;
  duration_seconds: number | null;
  size_bytes: number | null;
  is_favorite: boolean;
  created_at: string;
}

export interface CallSummary {
  status: "pending" | "processing" | "ready" | "failed";
  summary_text: string | null;
  action_items: string[];
  error_code: string | null;
}

export interface CallTranscript {
  recording_id: string;
  status: "not_started" | "pending" | "processing" | "ready" | "failed";
  error_code: string | null;
  full_text: string | null;
  segments: Array<{ start: number; end: number; text: string }>;
  language: string | null;
  generated_at: string | null;
  summary: CallSummary | null;
}

export function setCallRecordingConsent(callId: string, granted: boolean) {
  return apiFetch<RecordingConsentResult>(`/calls/${encodeURIComponent(callId)}/record/consent`, {
    method: "POST",
    body: JSON.stringify({ granted }),
  });
}

export function startCallRecording(callId: string, contentType: string) {
  return apiFetch<{ recording_id: string; status: string }>(
    `/calls/${encodeURIComponent(callId)}/record/start`,
    {
      method: "POST",
      body: JSON.stringify({ content_type: contentType }),
    }
  );
}

export function getCallRecordingPartUrl(callId: string, recordingId: string, partNumber: number) {
  return apiFetch<{ upload_url: string; expires_in: number }>(
    `/calls/${encodeURIComponent(callId)}/record/part-url`,
    {
      method: "POST",
      body: JSON.stringify({ recording_id: recordingId, part_number: partNumber }),
    }
  );
}

export function stopCallRecording(
  callId: string,
  payload: {
    recording_id: string;
    duration_seconds: number;
    parts: Array<{ part_number: number; etag: string }>;
  }
) {
  return apiFetch<{ recording_id: string; status: string }>(
    `/calls/${encodeURIComponent(callId)}/record/stop`,
    { method: "POST", body: JSON.stringify(payload) }
  );
}

export function abortCallRecording(callId: string, recordingId: string) {
  return apiFetch<{ recording_id: string; status: string }>(
    `/calls/${encodeURIComponent(callId)}/record/abort`,
    {
      method: "POST",
      body: JSON.stringify({ recording_id: recordingId }),
    }
  );
}

export function getCallRecording(callId: string) {
  return apiFetch<RecordingSession>(`/calls/${encodeURIComponent(callId)}/recording`);
}

export function setCallRecordingFavorite(callId: string, isFavorite: boolean) {
  return apiFetch<{ recording_id: string; is_favorite: boolean }>(
    `/calls/${encodeURIComponent(callId)}/recording/favorite`,
    { method: "PATCH", body: JSON.stringify({ is_favorite: isFavorite }) }
  );
}

export function getCallTranscript(callId: string) {
  return apiFetch<CallTranscript>(`/calls/${encodeURIComponent(callId)}/transcript`);
}

export function requestCallTranscription(callId: string) {
  return apiFetch<{ recording_id: string; status: string }>(
    `/calls/${encodeURIComponent(callId)}/transcribe`,
    { method: "POST" }
  );
}

export function requestCallSummary(callId: string) {
  return apiFetch<{ recording_id: string; status: string }>(
    `/calls/${encodeURIComponent(callId)}/summarize`,
    { method: "POST" }
  );
}
