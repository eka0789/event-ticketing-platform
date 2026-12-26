import type { SupabaseClient } from "@supabase/supabase-js";

export const EVENT_MEDIA_BUCKET = "event-media";
export const MAX_EVENT_MEDIA_BYTES = 5 * 1024 * 1024;
export const ALLOWED_EVENT_MEDIA_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export interface StoredEventMediaItem {
  name: string;
  path: string;
  publicUrl: string;
  size: number | null;
  createdAt: string | null;
}

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) return "upload.bin";
  if (cleaned.length <= 80) return cleaned;
  const dot = cleaned.lastIndexOf(".");
  if (dot > 0 && dot >= cleaned.length - 10) {
    const ext = cleaned.slice(dot);
    return `${cleaned.slice(0, 80 - ext.length)}${ext}`;
  }
  return cleaned.slice(0, 80);
}

export function validateEventMediaFile(file: File): string | null {
  if (!ALLOWED_EVENT_MEDIA_TYPES.includes(file.type as (typeof ALLOWED_EVENT_MEDIA_TYPES)[number])) {
    return "Format file harus JPEG, PNG, atau WebP.";
  }
  const lower = file.name.toLowerCase();
  const dot = lower.lastIndexOf(".");
  const ext = dot >= 0 ? lower.slice(dot) : "";
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return "Ekstensi file harus .jpg, .jpeg, .png, atau .webp.";
  }
  if (file.size <= 0) {
    return "File kosong tidak dapat diunggah.";
  }
  if (file.size > MAX_EVENT_MEDIA_BYTES) {
    return "Ukuran file maksimal 5 MB.";
  }
  return null;
}

export async function uploadEventMedia(
  supabase: SupabaseClient,
  userId: string,
  file: File
): Promise<{ path: string; publicUrl: string }> {
  const validationError = validateEventMediaFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const safeName = sanitizeFileName(file.name);
  const path = `${userId}/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage
    .from(EVENT_MEDIA_BUCKET)
    .upload(path, file, {
      cacheControl: "3600",
      contentType: file.type,
      upsert: false,
    });

  if (error) {
    throw new Error(error.message || "Gagal mengunggah file ke Supabase Storage.");
  }

  const { data } = supabase.storage.from(EVENT_MEDIA_BUCKET).getPublicUrl(path);
  return { path, publicUrl: data.publicUrl };
}

export async function listUserEventMedia(
  supabase: SupabaseClient,
  userId: string
): Promise<StoredEventMediaItem[]> {
  const { data, error } = await supabase.storage
    .from(EVENT_MEDIA_BUCKET)
    .list(userId, {
      limit: 50,
      sortBy: { column: "created_at", order: "desc" },
    });

  if (error) {
    throw new Error(error.message || "Gagal memuat daftar file media.");
  }

  return (data ?? [])
    .filter((entry) => Boolean(entry.name) && entry.name !== ".emptyFolderPlaceholder")
    .map((entry) => {
      const path = `${userId}/${entry.name}`;
      const { data: urlData } = supabase.storage.from(EVENT_MEDIA_BUCKET).getPublicUrl(path);
      const metadata = entry.metadata as { size?: number } | null | undefined;
      return {
        name: entry.name,
        path,
        publicUrl: urlData.publicUrl,
        size: typeof metadata?.size === "number" ? metadata.size : null,
        createdAt: entry.created_at ?? null,
      };
    });
}

export async function deleteEventMedia(
  supabase: SupabaseClient,
  path: string
): Promise<void> {
  const { error } = await supabase.storage.from(EVENT_MEDIA_BUCKET).remove([path]);
  if (error) {
    throw new Error(error.message || "Gagal menghapus file media.");
  }
}
