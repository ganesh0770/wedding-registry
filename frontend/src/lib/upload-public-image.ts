import { apiFetch } from "@/lib/api";

async function uploadPublicImage(endpoint: string, file: File, maxSize: number): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file.");
  if (file.size > maxSize) throw new Error(`Image must be ${Math.floor(maxSize / (1024 * 1024))} MB or smaller.`);
  const body = new FormData();
  body.append("file", file, file.name);
  const result = await apiFetch<{ public_url: string }>(endpoint, { method: "POST", body });
  return result.public_url;
}

export function uploadRegistryGiftImage(slug: string, file: File) {
  return uploadPublicImage(`/weddings/${encodeURIComponent(slug)}/gift-media`, file, 10 * 1024 * 1024);
}

export function uploadProfileAvatar(file: File) {
  return uploadPublicImage("/profile/avatar", file, 8 * 1024 * 1024);
}
