import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { SCHEMA_SQL } from "./schema";
import { seedDatabase } from "./seed";

export type SqlValue = string | number | bigint | null | Uint8Array;

/** Thin synchronous wrapper over node:sqlite with nested-safe transactions.
 *  Every mutation runs inside a transaction opened with BEGIN IMMEDIATE, so a
 *  second process or request can never interleave a read-modify-write. */
export class AppDb {
  private depth = 0;
  private savepoint = 0;
  constructor(private readonly raw: DatabaseSync) {}

  get<T>(sql: string, ...params: SqlValue[]): T | undefined {
    const row = this.raw.prepare(sql).get(...params) as T | undefined;
    return row ? ({ ...row } as T) : undefined;
  }
  all<T>(sql: string, ...params: SqlValue[]): T[] {
    return (this.raw.prepare(sql).all(...params) as T[]).map((row) => ({ ...row }) as T);
  }
  run(sql: string, ...params: SqlValue[]): { changes: number } {
    const r = this.raw.prepare(sql).run(...params);
    return { changes: Number(r.changes) };
  }
  exec(sql: string) {
    this.raw.exec(sql);
  }
  tx<T>(fn: () => T): T {
    if (this.depth > 0) {
      const name = `sp_${++this.savepoint}`;
      this.raw.exec(`SAVEPOINT ${name}`);
      this.depth++;
      try {
        const result = fn();
        this.raw.exec(`RELEASE ${name}`);
        return result;
      } catch (err) {
        this.raw.exec(`ROLLBACK TO ${name}`);
        this.raw.exec(`RELEASE ${name}`);
        throw err;
      } finally {
        this.depth--;
      }
    }
    this.raw.exec("BEGIN IMMEDIATE");
    this.depth = 1;
    try {
      const result = fn();
      this.raw.exec("COMMIT");
      return result;
    } catch (err) {
      try {
        this.raw.exec("ROLLBACK");
      } catch {
        /* already rolled back */
      }
      throw err;
    } finally {
      this.depth = 0;
    }
  }
  close() {
    this.raw.close();
  }
}

export function createDb(location = ":memory:", opts: { seed?: boolean } = {}): AppDb {
  if (location !== ":memory:") mkdirSync(path.dirname(location), { recursive: true });
  const raw = new DatabaseSync(location);
  const db = new AppDb(raw);
  db.exec("PRAGMA foreign_keys = ON;");
  if (location !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA busy_timeout = 5000;");
  }
  db.exec(SCHEMA_SQL);
  ensureSchemaUpgrades(db);
  if (opts.seed !== false) seedDatabase(db);
  return db;
}

function ensureSchemaUpgrades(db: AppDb) {
  const paymentCols = db.all<{ name: string }>("PRAGMA table_info(payments)");
  if (paymentCols.length > 0 && !paymentCols.some((c) => c.name === "redirect_url")) {
    db.exec("ALTER TABLE payments ADD COLUMN redirect_url TEXT;");
  }
  const eventCols = db.all<{ name: string }>("PRAGMA table_info(events)");
  if (eventCols.length > 0 && !eventCols.some((c) => c.name === "cover_url")) {
    db.exec("ALTER TABLE events ADD COLUMN cover_url TEXT NOT NULL DEFAULT '';");
  }
}

type Holder = { __ruangDb?: AppDb };
const holder = globalThis as unknown as Holder;

/** Process-wide singleton for the app. Lazy so importing a module never opens a file. */
export function getDb(): AppDb {
  if (!holder.__ruangDb) {
    const file = process.env.RUANG_DB_PATH || path.join(process.cwd(), "data", "ruang.db");
    holder.__ruangDb = createDb(file);
  }
  return holder.__ruangDb;
}

/** Test helper: swap in a fresh in-memory database (seeded unless seed=false). */
export function freshDb(opts: { seed?: boolean } = {}): AppDb {
  closeCurrent();
  const db = createDb(":memory:", opts);
  holder.__ruangDb = db;
  return db;
}

export function closeCurrent() {
  if (holder.__ruangDb) {
    try {
      holder.__ruangDb.close();
    } catch {
      /* ignore */
    }
    holder.__ruangDb = undefined;
  }
}

export const nowIso = () => new Date().toISOString();
export const newId = () => randomUUID();
