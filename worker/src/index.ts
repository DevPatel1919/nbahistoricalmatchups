// Court of All Time duel API (F09). All scored play, including guest play,
// goes through here. The static matchup explorer and tournaments never call it.
//
//   GET  /v1/health
//   POST /v1/guests                      -> { guestToken }
//   POST /v1/sets                        { mode, draw } -> IssuedSet (no answers); ranked needs an eligible account
//   POST /v1/invites/accept              { invite } -> { duelId, set } (the friend duel's identical set)
//   GET  /v1/duels/:id                   -> DuelState: open, waiting, expired, or revealed
//   POST /v1/duels/:id/submission        { setToken, picks } + Idempotency-Key -> DuelState (revealed or waiting)
//   POST /v1/duels/:id/stop-waiting      (match creator) -> DuelState: settles with no opponent
//   POST /v1/auth/magic-link             { email, turnstileToken } -> 202 (same answer for every address)
//   POST /v1/auth/verify                 { token, guestToken? } -> { sessionToken, account }
//   POST /v1/auth/sign-out               (session) -> { ok }
//   GET  /v1/account                     (session) -> AccountView
//   POST /v1/account/display-name        (session) { displayName } -> AccountView
//   POST /v1/account/delete              (session) { confirm: true } -> { ok }; deletes the account and its data
//   GET  /v1/leaderboard?board=daily|30d public, edge-cached -> LeaderboardView (flagged accounts left off)
//   POST /v1/daily/:n/result             { clientId, picks, score } -> { ok } (F12 Daily Three; a repeat is ignored)
//   GET  /v1/daily/:n/stats              public, edge-cached -> DailyCrowdStats (daily.ts)
//   POST /v1/ask                         { question, context? } or { context, suggested } -> event stream (F13, ask/route.ts)
//   POST /v1/ask/usage                   { clientId? } -> { limit, remaining, resetsAt } (F13, ask/usage.ts)
//   GET  /v1/dev/outbox?to=              local test doubles only -> last magic-link email
//   GET  /v1/admin/flags?status=         ADMIN_TOKEN -> the review queue (admin.ts); 404 without the token
//   POST /v1/admin/flags/:id             ADMIN_TOKEN { decision: "clear" | "uphold", note? } -> the decided flag
//   POST /v1/admin/sweep                 ADMIN_TOKEN -> runs the integrity detectors now, then stores fresh boards
//
// Scheduled (wrangler.jsonc triggers): settles ranked and friend matches whose
// timeout has passed, so forfeits and no-opponent fallbacks resolve unattended,
// then runs the integrity sweep (integrity.ts), which raises flags for review
// and purges expired data, then stores fresh leaderboards (leaderboard.ts),
// which requests read.

import { decideFlag, listFlags, requireAdmin, sweepNow } from "./admin";
import { askResponse, askUsage, purgeAskLog } from "./ask/route";
import { accountView, deleteAccount, requestMagicLink, setDisplayName, signOut, verifyMagicLink } from "./accounts";
import { clientKey, createGuest, requireAccount, requireParticipant } from "./auth";
import { crowdStatsResponse, recordResult } from "./daily";
import type { Env } from "./env";
import { ApiError, errorResponse, json, readJson, withCors } from "./http";
import { runIntegritySweep } from "./integrity";
import { leaderboardResponse, parseBoard, refreshBoards } from "./leaderboard";
import { acceptInvite, settleDue, startFriend, startRanked, stopWaiting } from "./matches";
import { issueSet, readDuel, submitPicks } from "./play";
import { ServiceUnavailable, outboxKey, servicesFor, testDoublesEnabled, type Services } from "./services";

async function route(request: Request, env: Env, services: Services): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method;

  if (method === "GET" && path === "/v1/health") return json({ ok: true, poolVersion: env.POOL_VERSION });

  if (method === "POST" && path === "/v1/guests") return json(await createGuest(request, env), 201);

  if (method === "POST" && path === "/v1/sets") {
    const participant = await requireParticipant(request, env);
    const body = await readJson(request);
    const mode = (body as { mode?: unknown } | null)?.mode;
    const ipKey = await clientKey(request, env);
    // startRanked runs assertRankedEligible before anything is issued.
    if (mode === "ranked") return json(await startRanked(env, participant, ipKey), 201);
    if (mode === "friend") return json(await startFriend(env, participant, ipKey, body), 201);
    return json(await issueSet(env, participant, ipKey, body), 201);
  }

  if (method === "POST" && path === "/v1/invites/accept") {
    const participant = await requireParticipant(request, env);
    return json(await acceptInvite(env, participant, await clientKey(request, env), await readJson(request)));
  }

  if (method === "POST" && path === "/v1/auth/magic-link") {
    return json(await requestMagicLink(request, env, services, await readJson(request)), 202);
  }
  if (method === "POST" && path === "/v1/auth/verify") return json(await verifyMagicLink(request, env, await readJson(request)));
  if (method === "POST" && path === "/v1/auth/sign-out") return json(await signOut(env, (await requireAccount(request, env)).token));
  if (method === "GET" && path === "/v1/account") return json(await accountView(env, (await requireAccount(request, env)).accountId));
  if (method === "POST" && path === "/v1/account/display-name") {
    const { accountId } = await requireAccount(request, env);
    return json(await setDisplayName(env, accountId, await readJson(request)));
  }
  if (method === "POST" && path === "/v1/account/delete") {
    const { accountId } = await requireAccount(request, env);
    return json(await deleteAccount(env, accountId, await readJson(request)));
  }
  if (method === "GET" && path === "/v1/leaderboard") return leaderboardResponse(env, parseBoard(url.searchParams.get("board")));

  const daily = /^\/v1\/daily\/([^/]{1,16})\/(result|stats)$/.exec(path);
  if (daily && method === "POST" && daily[2] === "result") {
    return json(await recordResult(env, await clientKey(request, env), daily[1], await readJson(request, 1024)));
  }
  if (daily && method === "GET" && daily[2] === "stats") return crowdStatsResponse(env, daily[1]);

  if (method === "POST" && path === "/v1/ask") return askResponse(request, env, await clientKey(request, env), services.ask);
  if (method === "POST" && path === "/v1/ask/usage") return json(await askUsage(request, env, await clientKey(request, env)));

  if (path.startsWith("/v1/admin/")) {
    await requireAdmin(request, env, await clientKey(request, env));
    if (method === "GET" && path === "/v1/admin/flags") return json(await listFlags(env, url));
    if (method === "POST" && path === "/v1/admin/sweep") return json(await sweepNow(env));
    const flag = /^\/v1\/admin\/flags\/([A-Za-z0-9_-]{1,64})$/.exec(path);
    if (method === "POST" && flag) return json(await decideFlag(env, flag[1], await readJson(request), Date.now()));
    throw new ApiError("not_found");
  }

  if (method === "GET" && path === "/v1/dev/outbox" && testDoublesEnabled(env)) {
    const message = await env.RATE_LIMITS.get(outboxKey(url.searchParams.get("to") ?? ""), { type: "json" });
    if (!message) throw new ApiError("not_found");
    return json(message);
  }

  const duel = /^\/v1\/duels\/([A-Za-z0-9_-]{1,64})(\/submission|\/stop-waiting)?$/.exec(path);
  if (duel && method === "GET" && !duel[2]) {
    return json(await readDuel(env, await requireParticipant(request, env), duel[1]));
  }
  if (duel && method === "POST" && duel[2] === "/submission") {
    const participant = await requireParticipant(request, env);
    const key = request.headers.get("idempotency-key");
    return json(await submitPicks(env, participant, duel[1], key, await readJson(request)));
  }
  if (duel && method === "POST" && duel[2] === "/stop-waiting") {
    return json(await stopWaiting(env, await requireParticipant(request, env), duel[1]));
  }
  throw new ApiError("not_found");
}

/** The whole API with its outside services injected; tests pass doubles here. */
export async function handle(request: Request, env: Env, services: Services): Promise<Response> {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }), origin, env.ALLOWED_ORIGINS);
  let response: Response;
  try {
    response = await route(request, env, services);
  } catch (error) {
    if (error instanceof ApiError) {
      response = errorResponse(error);
    } else if (error instanceof ServiceUnavailable) {
      console.error("duel-api auth service unavailable");
      response = errorResponse(new ApiError("auth_unavailable"));
    } else {
      // Log the error class only: messages from lower layers could carry data.
      console.error("duel-api unhandled", error instanceof Error ? error.name : typeof error);
      response = errorResponse(new ApiError("internal"));
    }
  }
  return withCors(response, origin, env.ALLOWED_ORIGINS);
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, servicesFor(env));
  },
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(
      (async () => {
        // Settle first, so the integrity sweep sees every result that is due.
        await settleDue(env, Date.now()).catch((error: unknown) => {
          console.error("duel-api settle sweep failed", error instanceof Error ? error.name : typeof error);
        });
        await runIntegritySweep(env, Date.now()).catch((error: unknown) => {
          console.error("duel-api integrity sweep failed", error instanceof Error ? error.name : typeof error);
        });
        // Last, so the boards include every settled result and leave off every new flag.
        await refreshBoards(env, Date.now()).catch((error: unknown) => {
          console.error("duel-api board refresh failed", error instanceof Error ? error.name : typeof error);
        });
        await purgeAskLog(env, Date.now()).catch((error: unknown) => {
          console.error("ask log purge failed", error instanceof Error ? error.name : typeof error);
        });
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
