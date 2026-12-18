import { ApiError } from "@/lib/api";
import { getChatMediaUploadUrl } from "@/lib/chat-api";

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
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let upload;
    try {
      upload = await getChatMediaUploadUrl(filename, contentType);
    } catch (error) {
      if (error instanceof ApiError && error.code === "STORAGE_NOT_CONFIGURED") {
        throw new Error("Chat media storage is not configured yet.");
      }
      throw error;
    }

    let response: Response;
    try {
      response = await fetch(upload.upload_url, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: file,
      });
    } catch {
      throw new Error(`${label} upload failed. Check the storage bucket CORS settings and try again.`);
    }
    if (response.ok) {
      return upload.key;
    }
    if (response.status === 403 && attempt === 0) continue;
    throw new Error(
      response.status === 403
        ? "The upload link was rejected. Please try uploading again."
        : `${label} upload failed (HTTP ${response.status}).`
    );
  }

  throw new Error(`Could not upload the selected ${label.toLowerCase()}.`);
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
