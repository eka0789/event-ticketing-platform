import { scryptSync, randomBytes, timingSafeEqual } from "crypto";

/** scrypt password hashing. Format: scrypt$<salt hex>$<hash hex>. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Kata sandi minimal 8 karakter";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Kata sandi harus berisi huruf dan angka";
  return null;
}
