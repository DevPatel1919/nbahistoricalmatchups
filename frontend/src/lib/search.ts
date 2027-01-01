// Team-season search, shared by every picker. No React in here.
//
// Words match in any order ("2017 warriors", "warriors 2019", "bulls 98"), and a
// team on its own lists all of its seasons, newest first. Every word must match.
// A half-typed year or name keeps matching, so the list narrows as people type.
// "2016-17" means the season stored as 2017. A word that matches no team at all
// is retried as a typo.

import type { IndexTeam } from "../types";

type SearchableTeam = Pick<IndexTeam, "key" | "season" | "city" | "name">;

/** Enough for every season of any team, or of both teams in a shared city. */
const DEFAULT_LIMIT = 150;

const NAME_ALIASES: Record<string, string[]> = {
  "76ers": ["sixers"],
  Bulls: ["chi"],
  Cavaliers: ["cavs", "cle"],
  Celtics: ["bos"],
  Clippers: ["clips", "lac"],
  Grizzlies: ["grizz"],
  Hawks: ["atl"],
  Heat: ["mia"],
  Kings: ["sac"],
  Knicks: ["knickerbockers", "nyk"],
  Lakers: ["lal"],
  Mavericks: ["mavs", "dal"],
  Nuggets: ["nuggs"],
  Pelicans: ["pels"],
  Raptors: ["raps"],
  Rockets: ["hou"],
  Spurs: ["sas"],
  SuperSonics: ["sonics"],
  Timberwolves: ["wolves", "twolves"],
  Warriors: ["dubs", "gsw"],
  Wizards: ["wiz"],
};

const CITY_ALIASES: Record<string, string[]> = {
  // The Clippers are filed under "LA" in 2026 and "Los Angeles" before it.
  LA: ["los", "angeles"],
  "Los Angeles": ["la"],
  "New Jersey": ["nj"],
  "New Orleans": ["nola", "no"],
  "New York": ["ny", "nyc"],
  "Oklahoma City": ["okc"],
  Philadelphia: ["philly"],
  "San Antonio": ["sa"],
};

const IGNORED_WORDS = new Set(["the", "season"]);

const YEAR_EXACT = 100;
const NAME_EXACT = 30;
const CITY_EXACT = 20;
const NAME_PREFIX = 10;
const CITY_PREFIX = 5;
const YEAR_PREFIX = 1;
const TYPO = 1;

/** "2016-17", "2016/2017" or "99-00" as the year the season ended, or null if not one season. */
function seasonFromRange(start: string, end: string): string | null {
  if ((Number(start) + 1) % 100 !== Number(end) % 100) return null;
  if (end.length === 4) return end;
  return start.length === 4 ? String(Number(start) + 1) : end;
}

function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/['’‘]/g, "")
    .replace(/\b(\d{4}|\d{2})\s*[-–—/]\s*(\d{4}|\d{2})\b/g, (range, start: string, end: string) =>
      seasonFromRange(start, end) ?? range,
    )
    .split(/[^a-z0-9]+/)
    .flatMap((word) =>
      // "2017warriors" and "warriors2017" are two words; "76ers" is one.
      /^76er?s?$/.test(word) ? [word] : (word.match(/76ers|\d+|[a-z]+/g) ?? []),
    )
    .filter((word) => !IGNORED_WORDS.has(word));
}

function wordsOf(text: string, aliases: string[] = []): string[] {
  const words = text.toLowerCase().split(/\s+/);
  // The joined form lets "trailblazers" and "goldenstate" match.
  return [...words, ...(words.length > 1 ? [words.join("")] : []), ...aliases];
}

interface Entry<T> {
  team: T;
  nameWords: string[];
  cityWords: string[];
}

function scoreYear(season: number, token: string): number {
  const full = String(season);
  const short = full.slice(2);
  if (token === full || token === short) return YEAR_EXACT;
  return full.startsWith(token) || short.startsWith(token) ? YEAR_PREFIX : 0;
}

function scoreToken<T extends SearchableTeam>({ team, nameWords, cityWords }: Entry<T>, token: string): number {
  const year = /^\d+$/.test(token) ? scoreYear(team.season, token) : 0;
  if (year > 0) return year;
  if (nameWords.includes(token)) return NAME_EXACT;
  if (cityWords.includes(token)) return CITY_EXACT;
  if (nameWords.some((word) => word.startsWith(token))) return NAME_PREFIX;
  if (cityWords.some((word) => word.startsWith(token))) return CITY_PREFIX;
  return 0;
}

/** Edits to turn a into b, counting two swapped neighbours as one. */
function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/** Whole names and cities within a letter or two of the token; short words get no leeway. */
function typoMatches(words: Iterable<string>, token: string): Set<string> {
  const matches = new Set<string>();
  if (!/^[a-z]{4,}$/.test(token)) return matches;
  let best = token.length >= 8 ? 2 : 1;
  for (const word of words) {
    if (word.length < 4) continue;
    // Also compare with the start of the word, for a typo in a half-typed name.
    const distance = Math.min(editDistance(token, word), editDistance(token, word.slice(0, token.length)));
    if (distance < best) matches.clear();
    if (distance <= best) {
      best = distance;
      matches.add(word);
    }
  }
  return matches;
}

/**
 * Teams matching every word of the query, best match first. Equal matches are
 * grouped by team name (the most recently active first), newest season first.
 */
export function searchTeams<T extends SearchableTeam>(teams: T[], query: string, limit = DEFAULT_LIMIT): T[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const entries: Entry<T>[] = teams.map((team) => ({
    team,
    nameWords: wordsOf(team.name, NAME_ALIASES[team.name]),
    cityWords: wordsOf(team.city, CITY_ALIASES[team.city]),
  }));
  const totals = new Array<number>(entries.length).fill(0);
  const matched = new Array<boolean>(entries.length).fill(true);

  for (const token of tokens) {
    let scores = entries.map((entry) => scoreToken(entry, token));
    if (scores.every((score) => score === 0)) {
      const words = new Set(entries.flatMap((entry) => [...entry.nameWords, ...entry.cityWords]));
      const typos = typoMatches(words, token);
      scores = entries.map(({ nameWords, cityWords }) =>
        nameWords.some((word) => typos.has(word)) || cityWords.some((word) => typos.has(word)) ? TYPO : 0,
      );
    }
    scores.forEach((score, i) => {
      totals[i] += score;
      if (score === 0) matched[i] = false;
    });
  }

  const results = entries.map(({ team }, i) => ({ team, score: totals[i] })).filter((_, i) => matched[i]);
  const latest = new Map<string, number>();
  for (const { team } of results) latest.set(team.name, Math.max(latest.get(team.name) ?? 0, team.season));

  results.sort(
    (a, b) =>
      b.score - a.score ||
      latest.get(b.team.name)! - latest.get(a.team.name)! ||
      a.team.name.localeCompare(b.team.name) ||
      b.team.season - a.team.season,
  );
  return results.slice(0, limit).map((r) => r.team);
}
