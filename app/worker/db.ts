// Small helpers over D1. Reads come back in the shapes the app has always used (booleans as
// true/false), and each action's writes go to the database as one all-or-nothing batch.

export type Row = Record<string, any>;
export type Stmt = D1PreparedStatement;

/** Columns stored as 0/1 that the app reads as true/false. */
const BOOLS: Record<string, string[]> = {
  settings: ['reminders'],
  instructors: ['active'],
  classes: ['pass', 'active'],
  products: ['on_sale'],
  events: ['published'],
  profiles: ['active', 'reminders', 'marketing', 'demo'],
  sessions: ['waitlist'],
  passes: ['comp'],
  bookings: ['late'],
  notifications: ['read'],
};

/** Hidden from the app: write-check tokens. */
const HIDDEN = ['ver'];

export const shape = (table: string, r: Row | null): Row | null => {
  if (!r) return r;
  const out: Row = { ...r };
  for (const k of BOOLS[table] ?? []) if (k in out) out[k] = !!out[k];
  for (const k of HIDDEN) delete out[k];
  return out;
};
export const shapeAll = (table: string, rows: Row[]) => rows.map(r => shape(table, r)!);

export const uuid = () => crypto.randomUUID();
export const nowIso = (ms = Date.now()) => new Date(ms).toISOString();
export const b = (v: unknown) => (v ? 1 : 0);

export class Db {
  constructor(public d1: D1Database) {}
  sql(q: string, ...args: unknown[]): Stmt { return this.d1.prepare(q).bind(...args.map(a => (a === undefined ? null : typeof a === 'boolean' ? b(a) : a))); }
  async all<T = Row>(q: string, ...args: unknown[]): Promise<T[]> { return ((await this.sql(q, ...args).all()).results ?? []) as T[]; }
  async one<T = Row>(q: string, ...args: unknown[]): Promise<T | null> { return ((await this.sql(q, ...args).first()) as T | null) ?? null; }
  /** Several reads in one round trip (D1 counts a batch as one query). */
  async reads(stmts: Stmt[]): Promise<Row[][]> { return (await this.d1.batch(stmts)).map(r => (r.results ?? []) as Row[]); }
  /** Writes, all or nothing. */
  async write(stmts: Stmt[]): Promise<void> { if (stmts.length) await this.d1.batch(stmts); }
}

/**
 * The database's own refusals, raised by the triggers and indexes in d1/migrations. They mean
 * somebody else acted between our read and our write; the caller reads again or explains.
 */
export type Refusal = 'session-full' | 'session-cancelled' | 'cap-below-taken' | 'no-credits' | 'event-full' | 'duplicate' | 'changed';

export function refusal(e: unknown): Refusal | null {
  const m = String((e as Error)?.message ?? e);
  for (const r of ['session-full', 'session-cancelled', 'cap-below-taken', 'no-credits', 'event-full', 'changed'] as const) if (m.includes(r)) return r;
  if (/UNIQUE constraint failed/i.test(m)) return 'duplicate';
  return null;
}
