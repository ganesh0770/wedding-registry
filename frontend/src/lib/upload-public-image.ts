import { apiFetch } from "@/lib/api";

type PresignedPublicImage = {
  upload_url: string;
  key: string;
  public_url: string;
  expires_in: number;
  max_file_size: number;
};

async function uploadPublicImage(endpoint: string, file: File, maxSize: number): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file.");
  if (file.size > maxSize) throw new Error(`Image must be ${Math.floor(maxSize / (1024 * 1024))} MB or smaller.`);
  const params = new URLSearchParams({
    filename: file.name,
    content_type: file.type || "application/octet-stream",
    file_size: String(file.size),
  });
  const upload = await apiFetch<PresignedPublicImage>(`${endpoint}?${params.toString()}`, { method: "POST" });
  let response: Response;
  try {
    response = await fetch(upload.upload_url, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });
  } catch {
    throw new Error("Image upload failed. Check the storage bucket CORS settings and try again.");
  }
  if (!response.ok) throw new Error(`Image upload failed (HTTP ${response.status}).`);
  return upload.public_url;
}

export function uploadRegistryGiftImage(slug: string, file: File) {
  return uploadPublicImage(`/weddings/${encodeURIComponent(slug)}/gift-media/presign`, file, 10 * 1024 * 1024);
}

export function uploadProfileAvatar(file: File) {
  return uploadPublicImage("/profile/avatar/presign", file, 8 * 1024 * 1024);
}
