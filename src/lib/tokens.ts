import { createHash, createHmac, timingSafeEqual } from "crypto";

/** Deterministic per-ticket QR token: `<ticketId>.<hmac>`. Only the SHA-256 hash of the
 *  full token is stored in the database; the raw token is re-derived for the ticket owner
 *  in their wallet and for nobody else. */
function ticketSecret(): string {
  const secret = process.env.TICKET_SIGNING_SECRET || (process.env.NODE_ENV === "production" ? "" : "ruang-local-dev-ticket-secret");
  if (!secret) throw new Error("TICKET_SIGNING_SECRET belum diatur");
  return secret;
}

function signature(ticketId: string): string {
  return createHmac("sha256", ticketSecret()).update(ticketId).digest("base64url").slice(0, 32);
}

export function ticketToken(ticketId: string): string {
  return `${ticketId}.${signature(ticketId)}`;
}

export function ticketTokenHash(ticketId: string): string {
  return createHash("sha256").update(ticketToken(ticketId)).digest("hex");
}

export function parseTicketToken(raw: string): { ticketId: string; token: string; hash: string } | null {
  const token = raw.trim();
  const dot = token.lastIndexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  const ticketId = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  let expected: Buffer;
  try {
    expected = Buffer.from(signature(ticketId));
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return { ticketId, token, hash: createHash("sha256").update(token).digest("hex") };
}
