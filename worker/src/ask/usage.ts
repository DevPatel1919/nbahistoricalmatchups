// The daily allowance for Ask the Court (F13 Session 8): each browser gets
// ASK_QUESTIONS_PER_DAY model-answered questions a UTC day, the same day the
// neuron budget uses. The browser's id is random and self-made, so a cleared
// browser gets a new allowance; the per-network cap bounds that. Counts are in D1,
// not KV like the other limits, because the visitor is shown what's left and KV
// reads can be a minute old.

import type { Env } from "../env";
import { ApiError } from "../http";

const DEFAULT_PER_DAY = 10;
/** A network (a household, a campus) gets this many browsers' worth. */
const NETWORK_MULTIPLE = 3;
const DAY_MS = 86_400_000;
const RETENTION_DAYS = 2;
const CLIENT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** What the visitor is told. resetsAt is the next UTC midnight, in epoch ms. */
export type Usage = { limit: number; remaining: number; resetsAt: number };
type Claim = { subject: string; max: number };

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function resetsAt(now: number): number {
  return (Math.floor(now / DAY_MS) + 1) * DAY_MS;
}

export function parseClientId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !CLIENT_ID.test(value)) throw new ApiError("bad_request");
  return value;
}

/** The counters a question uses, the one shown to the visitor first. With no browser id, the network gets one browser's allowance. */
function claimsFor(env: Env, clientId: string | null, ipKey: string): Claim[] {
  const configured = Number(env.ASK_QUESTIONS_PER_DAY);
  const scale = Number(env.RATE_LIMIT_SCALE);
  const perDay = (Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_PER_DAY) * (Number.isFinite(scale) ? Math.max(1, scale) : 1);
  const network = { subject: "n:" + ipKey, max: clientId ? perDay * NETWORK_MULTIPLE : perDay };
  return clientId ? [{ subject: "c:" + clientId, max: perDay }, network] : [network];
}

async function usedBy(db: D1Database, day: string, claim: Claim): Promise<number> {
  const row = await db.prepare("SELECT used FROM ask_usage WHERE day = ? AND subject = ?").bind(day, claim.subject).first<{ used: number }>();
  return row?.used ?? 0;
}

export async function readUsage(env: Env, db: D1Database, clientId: string | null, ipKey: string, now: number): Promise<Usage> {
  const claims = claimsFor(env, clientId, ipKey);
  const left = await Promise.all(claims.map(async (c) => c.max - (await usedBy(db, utcDay(now), c))));
  return { limit: claims[0].max, remaining: Math.max(0, Math.min(...left)), resetsAt: resetsAt(now) };
}

async function giveBack(db: D1Database, day: string, claims: Claim[]): Promise<void> {
  if (!claims.length) return;
  await db.batch(claims.map((c) => db.prepare("UPDATE ask_usage SET used = used - 1 WHERE day = ? AND subject = ? AND used > 0").bind(day, c.subject)));
}

/**
 * Takes one question from the day's allowance before any model call, or throws
 * ask_daily_limit. `refund` returns it, for a question the service failed to answer.
 */
export async function takeQuestion(env: Env, db: D1Database, clientId: string | null, ipKey: string, now: number): Promise<{ refund(): Promise<void> }> {
  const day = utcDay(now);
  const taken: Claim[] = [];
  for (const claim of claimsFor(env, clientId, ipKey)) {
    // One statement, so two tabs can't both take the last question.
    const row = await db
      .prepare(
        "INSERT INTO ask_usage (day, subject, used) VALUES (?, ?, 1)" +
          " ON CONFLICT (day, subject) DO UPDATE SET used = used + 1 WHERE used < ? RETURNING used",
      )
      .bind(day, claim.subject, claim.max)
      .first<{ used: number }>();
    if (!row) {
      await giveBack(db, day, taken);
      throw new ApiError("ask_daily_limit", Math.max(1, Math.ceil((resetsAt(now) - now) / 1000)));
    }
    taken.push(claim);
  }
  return { refund: () => giveBack(db, day, taken) };
}

export function purgeUsage(db: D1Database, now: number): D1PreparedStatement {
  return db.prepare("DELETE FROM ask_usage WHERE day < ?").bind(utcDay(now - (RETENTION_DAYS - 1) * DAY_MS));
}
