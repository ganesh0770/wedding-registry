import { apiFetch, ApiError } from "@/lib/api";

const MAX_CHAT_MEDIA_SIZE = 25 * 1024 * 1024;

export interface UploadedChatMedia {
  media_key: string;
  media_filename: string;
  media_content_type: string;
  media_size: number;
  message_type: "image" | "file";
}

async function uploadMediaObject(file: Blob, filename: string, contentType: string, label: string): Promise<string> {
  if (file.size > MAX_CHAT_MEDIA_SIZE) {
    throw new Error(`${label} must be 25 MB or smaller.`);
  }
  const body = new FormData();
  body.append("file", file, filename);
  try {
    const uploaded = await apiFetch<{
      media_key: string;
      media_filename: string;
      media_content_type: string;
      media_size: number;
    }>("/chat/media/upload", { method: "POST", body });
    return uploaded.media_key;
  } catch (error) {
    if (error instanceof ApiError && error.code === "STORAGE_NOT_CONFIGURED") {
      throw new Error("Chat media storage is not configured on this server.");
    }
    throw error instanceof Error ? error : new Error(`${label} upload failed.`);
  }
}

export async function uploadChatMedia(file: File): Promise<UploadedChatMedia> {
  const contentType = file.type || "application/octet-stream";
  const mediaKey = await uploadMediaObject(file, file.name, contentType, "File");
  return {
    media_key: mediaKey,
    media_filename: file.name,
    media_content_type: contentType,
    media_size: file.size,
    message_type: contentType.startsWith("image/") ? "image" : "file",
  };
}

export async function uploadVoiceMedia(blob: Blob, filename: string, contentType: string) {
  if (!contentType.startsWith("audio/")) {
    throw new Error("The recorded voice message has an unsupported audio type.");
  }
  const mediaKey = await uploadMediaObject(blob, filename, contentType, "Audio");
  return {
    media_key: mediaKey,
    media_filename: filename,
    media_content_type: contentType,
    media_size: blob.size,
    message_type: "voice" as const,
  };
}
