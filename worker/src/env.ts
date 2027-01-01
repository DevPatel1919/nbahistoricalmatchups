export interface Env {
  DB: D1Database;
  POOL: KVNamespace;
  RATE_LIMITS: KVNamespace;
  ALLOWED_ORIGINS: string;
  POOL_VERSION: string;
  /** Multiplies every rate limit. "1" in production; raised only for local e2e runs. */
  RATE_LIMIT_SCALE: string;
  GUEST_TOKEN_SECRET: string;
  SET_TOKEN_SECRET: string;
  /** Keys the email hash accounts are looked up by. Never rotate it: every account would be orphaned. */
  EMAIL_HASH_SECRET: string;
  /** Site origin that magic links point at, e.g. https://courtofalltime.com. Must be in ALLOWED_ORIGINS. */
  APP_ORIGIN: string;
  /** Resend API key and verified sender for magic-link email (services.ts). */
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** "1" swaps in local test doubles for email and Turnstile; ignored unless every origin is localhost. */
  AUTH_TEST_DOUBLES?: string;
  /** Seconds the public leaderboard is cached at the edge; "0" turns caching off. */
  LEADERBOARD_CACHE_SECONDS: string;
  /** Oldest stored board a request may serve, in seconds; "0" computes every request. */
  LEADERBOARD_REFRESH_SECONDS: string;
  /** Seconds a Daily Three crowd-stats response is cached at the edge; "0" turns caching off. */
  DAILY_STATS_CACHE_SECONDS: string;
  /** Bearer secret for the internal review queue (admin.ts). Unset: every admin path is 404. */
  ADMIN_TOKEN?: string;
  // Ask the Court (F13, src/ask/route.ts). Unset bindings: POST /v1/ask answers ask_unavailable.
  /** Its own database: chunks and FTS5, the daily budget, the question log. */
  ASK_DB?: D1Database;
  AI?: Ai;
  ASK_INDEX?: VectorizeIndex;
  /** "1" allows free-text questions; anything else is the kill switch. Suggested questions use no model and keep working. */
  ASK_ENABLED?: string;
  /** Estimated neurons a UTC day that free-text questions may spend. The account's free allowance is 10,000. */
  ASK_DAILY_NEURON_BUDGET?: string;
  /** Model-answered questions one browser may ask a UTC day (src/ask/usage.ts). */
  ASK_QUESTIONS_PER_DAY?: string;
  /** Which uploaded corpus to read (scripts/upload_rag_index.py). */
  ASK_RELEASE?: string;
  /** "1" keeps asked questions for 30 days, with no IP or client id. */
  ASK_LOG_QUESTIONS?: string;
}
