// Reading a question as a stats search (F13 Session 9). One short model call picks the
// stat, the filters and the order, as JSON. Everything it returns is checked against
// stats.ts's catalogs here, and the parts code can read more reliably (seasons and teams,
// from the entity linker; which player a name means) replace the model's reading.
// A plan that doesn't check out means no search, and the question is answered as before.

import { normalizeQuestion, type Link, type Linker } from "./linker";
import type { AskDeps, ChatMessage, PageContext } from "./pipeline";
import { clampLimit, FIRST_SEASON, LAST_SEASON, PLAYER_STATS, search, TEAM_STATS, type As, type Filter, type Order, type Plan, type Player, type StatsResult } from "./stats";

const MAX_TOKENS = 220;
const MAX_FILTERS = 4;
const MAX_PLAYERS = 6;

export const PLANNER_PROMPT = `You turn a question about NBA stats into one search over season stats, written as JSON. Reply with the JSON object only.

The data: every player's and every team's season from 1985-86 to 2025-26. A season goes by the year it ended: 2004-05 is 2005. Reply {"search":false} when a search of season stats can't answer: how the simulator works, who would win a matchup, a follow-up that isn't about stats, awards, injuries, trades, contracts, drafts, results of single games, stats against one opponent, or opinions like the best player ever.

Fields (leave out any you don't need):
"subject": "players" or "teams"
"sort": {"stat", "as", "order"}. order: "most" or "least" for the biggest or smallest number, "best" or "worst" for quality
"filters": [{"stat", "as", "op", "value"}]. op: ">=", ">", "<=", "<", "="
"players": full names, only for players the question itself names. Never list players from memory, and never put a team here. Write nicknames out: "Shaq" is "Shaquille O'Neal"
"position": "guard", "forward" or "center"
"playoffs": true for playoff stats. Players only, apart from the team stats playoff_wins and championships
"combine": true to add seasons together: career totals, a whole decade's totals, or a franchise's history. Otherwise each season is its own result
"champions": true for teams that won the title. "made_playoffs": true or false. Teams only
"better_than_named": true when the question asks which teams were better than one named team
"from", "to": seasons, for a period not already in <named>. The newest season is 2026
"min_games": only if the question gives a minimum
"limit": how many results, 1 to 10

Player stats: ${Object.keys(PLAYER_STATS).join(", ")}.
For players, as is "per_game" or "total". Averages are per_game; "most points" in a season is total; "leading scorer" is per_game. high_points is the most points in one game.
Team stats: ${Object.keys(TEAM_STATS).join(", ")}.
Team stats are already season averages. For words like "slow" or "great" with no number, filter with as "vs_league" and value in standard deviations: slow pace is {"stat":"pace","as":"vs_league","op":"<=","value":-0.5}.

Seasons and teams in <named> are applied for you. Don't repeat them in other fields.

Examples:
Who had the most assists in 2005? {"subject":"players","sort":{"stat":"assists","as":"total","order":"most"},"limit":5}
What did Jordan average in 1996? {"subject":"players","players":["Michael Jordan"],"sort":{"stat":"points","as":"per_game","order":"most"}}
How many players averaged 30 points in the 2010s? {"subject":"players","sort":{"stat":"points","as":"per_game","order":"most"},"filters":[{"stat":"points","as":"per_game","op":">=","value":30}],"limit":10}
Which teams won 60 games with a slow pace? {"subject":"teams","sort":{"stat":"wins","order":"most"},"filters":[{"stat":"wins","op":">=","value":60},{"stat":"pace","as":"vs_league","op":"<=","value":-0.5}],"limit":10}
Who has the most career playoff points? {"subject":"players","playoffs":true,"combine":true,"sort":{"stat":"points","as":"total","order":"most"}}
Which franchise has won the most titles? {"subject":"teams","combine":true,"sort":{"stat":"championships","order":"most"}}
Compare Kobe Bryant and Tracy McGrady in 2003. {"subject":"players","players":["Kobe Bryant","Tracy McGrady"],"sort":{"stat":"points","as":"per_game","order":"most"}}
What was the best team that missed the playoffs? {"subject":"teams","made_playoffs":false,"sort":{"stat":"win_pct","order":"best"}}
Why does the simulator like the 1996 Bulls? {"search":false}`;

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);
const LETTERS: Record<string, string> = { ı: "i", ð: "d", đ: "d", ø: "o", ł: "l", æ: "ae", ß: "ss" };

/** The Worker's side of normalize_name in src/rag/stats_table.py. */
export function normalizeName(name: string): string {
  const ascii = name
    .toLowerCase()
    .replace(/[ıðđøłæß]/g, (c) => LETTERS[c])
    .normalize("NFKD")
    .replace(/[‐-―-]/g, " ")
    .replace(/[^a-z0-9\s]/g, "");
  const words = ascii.split(/\s+/).filter(Boolean);
  while (words.length > 2 && SUFFIXES.has(words[words.length - 1])) words.pop();
  return words.join(" ");
}

const surname = (player: Player) => player.norm.split(" ").slice(1).join(" ");

/** The player a name means: an exact name or nickname first, then a surname. Ties go to who played in those seasons, then to who scored more. */
export function findPlayer(players: Player[], typed: string, seasons: number[]): Player | null {
  const name = normalizeName(typed);
  if (!name) return null;
  const exact = players.filter((p) => p.norm === name || p.aliases.includes(name));
  const found = exact.length ? exact : players.filter((p) => surname(p) === name);
  const suffix = /\b(jr|ii|iii|iv)\b\.?$/i.exec(typed.trim())?.[1].toLowerCase();
  const active = (p: Player) => (seasons.length && !seasons.some((s) => s >= p.first && s <= p.last) ? 0 : 1);
  const named = (p: Player) => (suffix && p.name.toLowerCase().replace(/\./g, "").endsWith(" " + suffix) ? 1 : 0);
  return [...found].sort((a, b) => named(b) - named(a) || active(b) - active(a) || b.points - a.points)[0] ?? null;
}

// One isolate reads the names once; an upload shows up when the isolate is replaced.
let players: Promise<Player[]> | null = null;

export function resetPlayers(): void {
  players = null;
}

async function loadPlayers(db: D1Database): Promise<Player[]> {
  const rows = await db
    .prepare("SELECT player_id, name, norm, aliases, first_season, last_season, career_points, started_earlier FROM ask_players")
    .all<{ player_id: number; name: string; norm: string; aliases: string; first_season: number; last_season: number; career_points: number; started_earlier: number }>();
  return rows.results.map((r) => ({
    id: r.player_id,
    name: r.name,
    norm: r.norm,
    aliases: r.aliases ? r.aliases.split("|") : [],
    first: r.first_season,
    last: r.last_season,
    points: r.career_points,
    startedEarlier: r.started_earlier === 1,
  }));
}

/** The tables may not be uploaded yet, or D1 may be replacing them: then there is no search, and the rest still answers. */
async function allPlayers(db: D1Database): Promise<Player[]> {
  players ??= loadPlayers(db);
  try {
    const list = await players;
    if (!list.length) players = null;
    return list;
  } catch {
    players = null;
    return [];
  }
}

// ---------------------------------------------------------------------------
// Which questions are worth a planning call
// ---------------------------------------------------------------------------

const STATS_WORDS =
  /\b(most|least|fewest|best|worst|highest|lowest|biggest|fastest|slowest|top|leaders?|leading|led|lead|rank|ranked|ranking|averag\w*|totals?|career|record|records|how many|how much|number of|which teams?|what teams?|which players?|what players?|who (?:had|has|scored|made|shot|won)|wins|losses|pace|better|worse|slow|fast|defen[cs]\w*|offen[cs]\w*|ratings?|per game|at least|more than|fewer than|less than|over \d|under \d|points?|scor\w*|rebound\w*|assists?|steals?|blocks?|turnovers?|threes|3s|3pt|three[- ]point\w*|free throws?|shooting|ppg|rpg|apg|stats?|statistics|numbers|(?:double|triple)[- ]doubles?|titles?|championships?)\b/;
// Questions about the site's own model, which have their own sources.
const ABOUT_SIMULATOR = /\b(simulator|simulation|the model|this site|favou?rs?|favou?red)\b/;
const KNOWN_SCORER = 3000;

export function worthPlanning(question: string, list: Player[]): boolean {
  const text = normalizeQuestion(question);
  if (ABOUT_SIMULATOR.test(text)) return false;
  if (STATS_WORDS.test(text)) return true;
  const padded = " " + normalizeName(text) + " ";
  return list.some((p) => padded.includes(" " + p.norm + " ") || p.aliases.some((a) => padded.includes(" " + a + " ")) || (p.points >= KNOWN_SCORER && surname(p).length > 3 && padded.includes(" " + surname(p) + " ")));
}

// ---------------------------------------------------------------------------
// Checking a plan
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

/** The JSON object in a reply, with or without a code fence or words around it. */
export function parseReply(reply: string): Json | null {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(reply.slice(start, end + 1));
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

const ORDERS: Order[] = ["most", "least", "best", "worst"];
const OPS: Filter["op"][] = [">=", "<=", "=", ">", "<"];
const POSITIONS: Record<string, "G" | "F" | "C"> = { guard: "G", forward: "F", center: "C", centre: "C" };

const has = (catalog: object, stat: unknown): stat is string => typeof stat === "string" && Object.hasOwn(catalog, stat);

function readAs(subject: Plan["subject"], stat: string, as: unknown): As | null {
  if (subject === "teams") return as === "vs_league" ? (TEAM_STATS[stat].z ? "vs_league" : null) : "total";
  return as === "per_game" && PLAYER_STATS[stat].kind === "sum" && stat !== "games" ? "per_game" : "total";
}

/** People and the model write percentages as 40 or 0.4; the tables hold 0.4. */
function readValue(subject: Plan["subject"], stat: string, as: As, value: unknown): number | null {
  const n = typeof value === "string" ? Number(value.replace(/[%,]/g, "")) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 1e6) return null;
  const share = subject === "players" ? PLAYER_STATS[stat].kind === "rate" : TEAM_STATS[stat].format === "percent" && as !== "vs_league";
  return share && n > 1.5 ? n / 100 : n;
}

const season = (value: unknown): number | null => {
  const n = Number(value);
  return value !== null && value !== undefined && Number.isInteger(n) && n >= FIRST_SEASON - 40 && n <= LAST_SEASON + 10 ? Math.min(LAST_SEASON, Math.max(FIRST_SEASON, n)) : null;
};

/** What a question with no stat of its own ("compare these two", "the best team") is sorted by. */
const DEFAULT_SORT = { players: { stat: "points", as: "per_game", order: "most" }, teams: { stat: "win_pct", order: "best" } };

/** Whether the question mentions a player: any name of theirs that isn't just an initial. */
function mentions(question: string, player: Player): boolean {
  const padded = " " + normalizeName(question).replace(/s\b/g, "") + " ";
  return [...player.norm.split(" "), ...player.aliases].some((name) => name.length > 2 && padded.includes(" " + name.replace(/s\b/g, "") + " "));
}

const ASKS_WHO = /\b(who|whose|which|what (?:player|guard|forward|center|centre)|most|least|fewest|best|worst|highest|lowest|top|leaders?|led|leading)\b/;

/** Players the question names in full, for a comparison the model wouldn't plan ("who was better, ... or ...?"). */
function namedInFull(question: string, list: Player[]): string[] {
  const padded = " " + normalizeName(question) + " ";
  return [...new Set(list.filter((p) => p.norm.includes(" ") && padded.includes(" " + p.norm + " ")).map((p) => p.name))];
}

export type Reading = { plan: Plan } | { missing: string } | null;

/** A plan from the model's JSON, or null when any part isn't in the catalogs. missing: a named player the data doesn't have. */
export function readPlan(raw: Json, link: Link, list: Player[], question = "", linker: Linker | null = null): Reading {
  if (raw.search === false || (raw.subject !== "players" && raw.subject !== "teams")) return null;
  const subject = raw.subject;
  // With nothing else to go on, a default stat would answer a question nobody asked.
  const narrowed = [raw.players, raw.filters].some((x) => Array.isArray(x) && x.length > 0) || (subject === "teams" && (typeof raw.made_playoffs === "boolean" || raw.champions === true));
  const catalog = subject === "players" ? PLAYER_STATS : TEAM_STATS;
  const { stat, as, order } = isObject(raw.sort) ? raw.sort : raw.sort === undefined && narrowed ? (DEFAULT_SORT[subject] as Json) : {};
  if (!has(catalog, stat)) return null;
  const sortAs = readAs(subject, stat, as);
  if (sortAs === null) return null;

  const filters: Filter[] = [];
  if (raw.filters !== undefined && !Array.isArray(raw.filters)) return null;
  for (const item of (raw.filters as unknown[] | undefined) ?? []) {
    // A dropped filter would answer a different question, so a bad one ends the search.
    if (!isObject(item) || !has(catalog, item.stat) || !OPS.includes(item.op as Filter["op"])) return null;
    const filterAs = readAs(subject, item.stat, item.as);
    const value = filterAs === null ? null : readValue(subject, item.stat, filterAs, item.value);
    if (filterAs === null || value === null) return null;
    filters.push({ stat: item.stat, as: filterAs, op: item.op as Filter["op"], value });
  }
  if (filters.length > MAX_FILTERS) return null;

  // The linker's seasons are the question's own. The model's only widen two named years
  // into a span ("between 2000 and 2005"), or fill in a period with no year ("the last five seasons").
  const from = season(raw.from);
  const to = season(raw.to);
  const typed: [number, number] | null = from === null && to === null ? null : [from ?? FIRST_SEASON, to ?? LAST_SEASON];
  let range = link.range;
  let seasons = range ? [] : link.seasons;
  if (!range && typed && typed[0] <= typed[1]) {
    if (!seasons.length) range = typed;
    else if (seasons.length === 2 && seasons[0] === typed[0] && seasons[1] === typed[1]) [range, seasons] = [typed, []];
  }

  const active = [...seasons, ...link.keys.map((k) => Number(k.slice(0, 4)))];
  if (range) for (let s = range[0]; s <= range[1]; s++) active.push(s);
  let found: Player[] = [];
  const franchises = [...link.franchises];
  if (subject === "players" && Array.isArray(raw.players)) {
    for (const name of raw.players.slice(0, MAX_PLAYERS)) {
      if (typeof name !== "string" || !name.trim()) continue;
      const player = findPlayer(list, name, active);
      // "A Laker" can come back as a player called Los Angeles Lakers.
      const team = player ? undefined : (linker?.link(name).franchises[0] ?? linker?.link(name + "s").franchises[0]);
      if (team) {
        if (!franchises.includes(team)) franchises.push(team);
        continue;
      }
      if (!player) return { missing: name.trim().slice(0, 60) };
      if (!found.includes(player)) found.push(player);
    }
  }

  // Players the question never names are the model's guess at who might lead, and searching only
  // them gives a wrong leader (staging said Jordan led the 1996 Bulls in rebounding). A single one
  // is kept when the question isn't asking who: it may be a nickname the data doesn't know.
  if (question && !found.some((p) => mentions(question, p)) && (found.length > 1 || ASKS_WHO.test(normalizeQuestion(question)))) found = [];

  const stage = raw.playoffs === true ? "playoffs" : "regular";
  // Team rows hold regular-season averages; a playoff average would be the wrong number.
  const playoffTeamStats = ["playoff_wins", "championships"];
  if (subject === "teams" && stage === "playoffs" && ![stat, ...filters.map((f) => f.stat)].every((s) => playoffTeamStats.includes(s))) return null;
  // One season has at most one title, so titles are only worth counting over several.
  const combine = raw.combine === true || (subject === "teams" && stat === "championships");
  if (combine && subject === "teams" && ![stat, ...filters.map((f) => f.stat)].every((s) => TEAM_STATS[s].combined)) return null;

  const betterThan = raw.better_than_named === true && subject === "teams" && !combine && link.keys.length === 1 ? link.keys[0] : null;
  const minGames = Number(raw.min_games);
  const flag = (value: unknown) => (typeof value === "boolean" && subject === "teams" ? value : null);
  return {
    plan: {
      subject,
      stage,
      combine,
      sort: { stat, as: sortAs, order: ORDERS.includes(order as Order) ? (order as Order) : "most" },
      filters,
      players: found,
      position: subject === "players" && typeof raw.position === "string" ? (POSITIONS[raw.position.toLowerCase()] ?? null) : null,
      teamKeys: link.keys,
      nicknames: link.keys.length ? [] : franchises,
      range,
      seasons,
      champions: flag(raw.champions),
      madePlayoffs: flag(raw.made_playoffs),
      betterThan,
      minGames: subject === "players" && Number.isInteger(minGames) && minGames > 0 && minGames <= 2000 ? minGames : null,
      // Named players are all shown, a season each.
      limit: found.length ? 10 : clampLimit(raw.limit),
    },
  };
}

/** The question's teams and seasons, without reading a team into a player's name ("Magic Johnson"). */
export function linkAround(linker: Linker, question: string, list: Player[]): Link {
  let text = question;
  for (const p of list) {
    for (const name of [p.name, ...p.aliases.filter((a) => a.includes(" "))]) {
      const at = text.toLowerCase().indexOf(name.toLowerCase());
      if (at >= 0) text = text.slice(0, at) + "someone" + text.slice(at + name.length);
    }
  }
  return linker.link(text);
}

export const seasonName = (s: number) => s - 1 + "-" + String(s % 100).padStart(2, "0");

export function plannerMessages(question: string, link: Link, titles: (key: string) => string): ChatMessage[] {
  const named = [
    ...link.keys.map(titles),
    ...link.franchises,
    ...link.seasons.map(seasonName),
    ...(link.range ? [seasonName(link.range[0]) + " to " + seasonName(link.range[1])] : []),
  ];
  const safe = question.replaceAll("<", "(").replaceAll(">", ")");
  return [
    { role: "system", content: PLANNER_PROMPT },
    { role: "user", content: "<named>" + (named.join("; ") || "nothing") + "</named>\n<question>" + safe + "</question>" },
  ];
}

// On a matchup page "who scored the most?" means those two teams, unless it says otherwise.
const LEAGUE_WIDE = /\b(ever|all[- ]time|history|league|nba|any team|all teams|career)\b/;

function withPage(link: Link, question: string, context: PageContext | null): Link {
  const open = link.keys.length || link.seasons.length || link.range || link.franchises.length;
  return !context || open || LEAGUE_WIDE.test(normalizeQuestion(question)) ? link : { ...link, keys: [context.a, context.b] };
}

export type Searched = { result: StatsResult | null; neurons: number };

/** Read the question as a search and run it. No search is not a failure: the question is answered from the rest. */
export async function statsSearch(deps: AskDeps, question: string, context: PageContext | null = null): Promise<Searched> {
  const { db, linker, models, titles } = deps;
  if (!db) return { result: null, neurons: 0 };
  const list = await allPlayers(db);
  if (!list.length || !worthPlanning(question, list)) return { result: null, neurons: 0 };
  const link = withPage(linkAround(linker, question, list), question, context);
  const title = (key: string) => titles.get(key) ?? key;
  const reply = await models.chat(plannerMessages(question, link, title), MAX_TOKENS);
  const raw = parseReply(reply.text);
  let reading = raw && readPlan(raw, link, list, question, linker);
  if (!reading) {
    const compared = namedInFull(question, list);
    if (compared.length >= 2) reading = readPlan({ subject: "players", players: compared, combine: !link.seasons.length && !link.keys.length }, link, list, question, linker);
  }
  if (!reading) return { result: null, neurons: reply.neurons };
  if ("missing" in reading) {
    const searched = "Players named " + reading.missing;
    return { neurons: reply.neurons, result: { searched, summary: null, fact: "Stats search of the site's data (" + searched + "). No player by that name played in the seasons the site covers." } };
  }
  try {
    return { result: await search(db, reading.plan, title), neurons: reply.neurons };
  } catch (error) {
    console.error("stats search failed", error instanceof Error ? error.message : typeof error);
    return { result: null, neurons: reply.neurons };
  }
}
