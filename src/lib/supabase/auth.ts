import { z } from "zod";

export const DEFAULT_AUTH_REDIRECT = "/supabase-demo";

export function sanitizeRedirectPath(next?: string | null): string {
  if (!next) return DEFAULT_AUTH_REDIRECT;
  const trimmed = next.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return DEFAULT_AUTH_REDIRECT;
  }
  return trimmed;
}

export const supabaseSignInSchema = z.object({
  email: z.string().trim().email("Format email tidak valid."),
  password: z.string().min(8, "Password minimal 8 karakter."),
});

export const supabaseSignUpSchema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter.").max(80, "Nama maksimal 80 karakter.").optional(),
  email: z.string().trim().email("Format email tidak valid."),
  password: z.string().min(8, "Password minimal 8 karakter."),
});
