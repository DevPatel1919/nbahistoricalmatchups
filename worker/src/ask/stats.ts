// The stats search for Ask the Court (F13 Session 9). A question becomes a Plan
// (planner.ts): which table, which stat to sort by, which filters. This file turns a
// plan into one SELECT and the rows into a fact the generator answers from.
//
// The language model never writes SQL. Every column and expression below comes from the
// two catalogs, every value is bound, and the statement only reads.
// Tables: worker/migrations-ask/0003_ask_stats.sql, filled by scripts/build_ask_stats.py.

import { DASH, fixed, seasonLabel, signed } from "./textfmt";

export const FIRST_SEASON = 1986;
export const LAST_SEASON = 2026;
export const MAX_ROWS = 10;
const DEFAULT_ROWS = 5;

// ---------------------------------------------------------------------------
// Catalogs
// ---------------------------------------------------------------------------

/** sum: added up over games. rate: made over attempted. high: the best single game. */
type PlayerStat = { kind: "sum" | "rate" | "high"; label: string; sql: string; detail?: [made: string, tried: string]; short?: string; lowerIsBetter?: boolean };

const sum = (label: string, sql: string, lowerIsBetter = false): PlayerStat => ({ kind: "sum", label, sql, lowerIsBetter });

export const PLAYER_STATS: Record<string, PlayerStat> = {
  points: sum("points", "points"),
  rebounds: sum("rebounds", "rebounds"),
  assists: sum("assists", "assists"),
  steals: sum("steals", "steals"),
  blocks: sum("blocks", "blocks"),
  threes_made: sum("threes made", "threes_made"),
  threes_attempted: sum("threes attempted", "threes_attempted"),
  turnovers: sum("turnovers", "turnovers", true),
  minutes: sum("minutes", "minutes"),
  games: sum("games", "games"),
  offensive_rebounds: sum("offensive rebounds", "offensive_rebounds"),
  defensive_rebounds: sum("defensive rebounds", "defensive_rebounds"),
  fg_made: sum("field goals made", "fg_made"),
  fg_attempted: sum("field goals attempted", "fg_attempted"),
  ft_made: sum("free throws made", "ft_made"),
  ft_attempted: sum("free throws attempted", "ft_attempted"),
  fouls: sum("fouls", "fouls", true),
  double_doubles: sum("double-doubles", "double_doubles"),
  triple_doubles: sum("triple-doubles", "triple_doubles"),
  games_40_points: sum("games with at least 40 points", "games_40_points"),
  games_50_points: sum("games with at least 50 points", "games_50_points"),
  fg_pct: { kind: "rate", label: "field goal %", sql: "1.0 * fg_made / NULLIF(fg_attempted, 0)", detail: ["fg_made", "fg_attempted"], short: "from the field" },
  three_pct: { kind: "rate", label: "three-point %", sql: "1.0 * threes_made / NULLIF(threes_attempted, 0)", detail: ["threes_made", "threes_attempted"], short: "from three" },
  ft_pct: { kind: "rate", label: "free throw %", sql: "1.0 * ft_made / NULLIF(ft_attempted, 0)", detail: ["ft_made", "ft_attempted"], short: "on free throws" },
  true_shooting: { kind: "rate", label: "true shooting", short: "true shooting", sql: "points / NULLIF(2.0 * (fg_attempted + 0.44 * ft_attempted), 0)" },
  effective_fg: { kind: "rate", label: "effective field goal %", short: "effective field goals", sql: "(fg_made + 0.5 * threes_made) / NULLIF(fg_attempted, 0)" },
  high_points: { kind: "high", label: "points", sql: "high_points" },
  high_rebounds: { kind: "high", label: "rebounds", sql: "high_rebounds" },
  high_assists: { kind: "high", label: "assists", sql: "high_assists" },
};

const SUMMED = ["games", "minutes", "points", "rebounds", "offensive_rebounds", "defensive_rebounds", "assists", "steals", "blocks", "turnovers", "fouls",
  "fg_made", "fg_attempted", "threes_made", "threes_attempted", "ft_made", "ft_attempted", "double_doubles", "triple_doubles", "games_40_points", "games_50_points"];
const HIGHS = ["high_points", "high_rebounds", "high_assists"];

/** format: how a value is written. relative: across seasons, teams are ranked against their own league, as the site's lists are. */
type TeamStat = { label: string; format: "count" | "one" | "signed" | "percent"; z: boolean; relative: boolean; lowerIsBetter?: boolean; combined?: boolean };

const rating = (label: string, format: TeamStat["format"], lowerIsBetter = false): TeamStat => ({ label, format, z: true, relative: true, lowerIsBetter });
const average = (label: string, lowerIsBetter = false): TeamStat => ({ label: label + " per game", format: "one", z: true, relative: false, lowerIsBetter });

export const TEAM_STATS: Record<string, TeamStat> = {
  wins: { label: "wins", format: "count", z: false, relative: false, combined: true },
  losses: { label: "losses", format: "count", z: false, relative: false, lowerIsBetter: true, combined: true },
  win_pct: { label: "win %", format: "percent", z: true, relative: false, combined: true },
  playoff_wins: { label: "playoff wins", format: "count", z: false, relative: false, combined: true },
  championships: { label: "championships", format: "count", z: false, relative: false, combined: true },
  net_rating: rating("net rating", "signed"),
  offensive_rating: rating("offensive rating", "one"),
  defensive_rating: rating("defensive rating", "one", true),
  pace: rating("pace", "one"),
  true_shooting: rating("true shooting", "percent"),
  effective_fg: rating("effective field goal %", "percent"),
  fg_pct: rating("field goal %", "percent"),
  three_pct: rating("three-point %", "percent"),
  ft_pct: rating("free throw %", "percent"),
  opponent_effective_fg: rating("opponent effective field goal %", "percent", true),
  turnover_pct: rating("turnover %", "percent", true),
  forced_turnover_pct: rating("forced turnover %", "percent"),
  assist_pct: rating("assist %", "percent"),
  points: average("points"),
  points_allowed: average("points allowed", true),
  point_diff: { ...average("point difference"), format: "signed" },
  rebounds: average("rebounds"),
  offensive_rebounds: average("offensive rebounds"),
  assists: average("assists"),
  steals: average("steals"),
  blocks: average("blocks"),
  turnovers: average("turnovers", true),
};

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

/** total and per_game are for players' summed stats; vs_league is standard deviations from the league, for teams. */
export type As = "total" | "per_game" | "vs_league";
export type Order = "most" | "least" | "best" | "worst";
export type Filter = { stat: string; as: As; op: ">=" | "<=" | "=" | ">" | "<"; value: number };
export type Player = { id: number; name: string; norm: string; aliases: string[]; first: number; last: number; points: number; startedEarlier: boolean };

export type Plan = {
  subject: "players" | "teams";
  stage: "regular" | "playoffs";
  /** One result per season, or each player's or franchise's seasons added up. */
  combine: boolean;
  sort: { stat: string; as: As; order: Order };
  filters: Filter[];
  players: Player[];
  position: "G" | "F" | "C" | null;
  /** Team-seasons and franchises the question names. */
  teamKeys: string[];
  nicknames: string[];
  /** Inclusive, by the year a season ended. Null: every season. */
  range: [number, number] | null;
  seasons: number[];
  champions: boolean | null;
  madePlayoffs: boolean | null;
  /** Only teams better at the sort stat than this one. */
  betterThan: string | null;
  minGames: number | null;
  limit: number;
};

export type StatsResult = { fact: string; searched: string; summary: string | null };

type Row = Record<string, number | string>;
type Query = { sql: string; values: (string | number)[] };

const marks = (n: number) => Array(n).fill("?").join(", ");

export function seasonsCovered(plan: Plan): number[] {
  if (plan.seasons.length) return plan.seasons;
  const [first, last] = plan.range ?? [FIRST_SEASON, LAST_SEASON];
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

function seasonWhere(plan: Plan, where: string[], values: (string | number)[]): void {
  // A named team-season already says which season.
  if (plan.teamKeys.length && !plan.betterThan) return;
  if (plan.seasons.length) {
    where.push("season IN (" + marks(plan.seasons.length) + ")");
    values.push(...plan.seasons);
  } else if (plan.range) {
    where.push("season BETWEEN ? AND ?");
    values.push(...plan.range);
  }
}

const descending = (order: Order, lowerIsBetter = false) => order === "most" || (order === "best" && !lowerIsBetter) || (order === "worst" && lowerIsBetter);

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

function playerValue(stat: string, as: As): string {
  const s = PLAYER_STATS[stat];
  return s.kind === "sum" && as === "per_game" && stat !== "games" ? "1.0 * " + s.sql + " / games" : s.sql;
}

/** A season total that qualifies a player who missed too many games, as in the NBA's own rules (82-game season). */
const QUALIFYING_TOTAL: Record<string, number> = { points: 1400, rebounds: 800, assists: 400, steals: 125, blocks: 100 };
/** Makes needed in an 82-game season before a percentage counts. */
const QUALIFYING_MAKES: Record<string, [column: string, makes: number, word: string]> = {
  fg_pct: ["fg_made", 300, "field goals made"],
  effective_fg: ["fg_made", 300, "field goals made"],
  true_shooting: ["fg_made", 300, "field goals made"],
  three_pct: ["threes_made", 82, "threes made"],
  ft_pct: ["ft_made", 125, "free throws made"],
};
// The NBA's own three-point minimum: 82 makes with the shorter line (1994-97) and since 2013-14, fewer in between and before.
const FEWER_THREES: [from: number, to: number, makes: number][] = [[FIRST_SEASON, 1994, 50], [1998, 2013, 55]];
const PLAYOFF_GAMES = 5;
const PLAYOFF_SHARE = 0.1;
const CAREER_GAMES = 400;

/**
 * The minimum for averages and percentages, so a player with one hot game doesn't lead.
 * Named players are always shown. sql has no user input in it: every number is from here.
 */
function minimum(plan: Plan): { sql: string[]; words: string[] } {
  if (plan.minGames !== null) return { sql: ["games >= " + plan.minGames], words: [plan.minGames + " games"] };
  if (plan.players.length) return { sql: [], words: [] };
  const used = [plan.sort, ...plan.filters.filter((f) => f.op === ">=" || f.op === ">" || f.op === "=")];
  const averages = used.filter((u) => PLAYER_STATS[u.stat].kind === "sum" && u.as === "per_game").map((u) => u.stat);
  const rates = [...new Set(used.map((u) => u.stat).filter((stat) => QUALIFYING_MAKES[stat]))];
  const fewest = !descending(plan.sort.order, PLAYER_STATS[plan.sort.stat].lowerIsBetter);
  const sql: string[] = [];
  const words: string[] = [];
  const team = plan.teamKeys.length > 0 || plan.nicknames.length > 0;
  const years = seasonsCovered(plan).length;

  if (averages.length || (fewest && !rates.length)) {
    if (plan.combine) {
      const games = plan.stage === "playoffs" ? Math.min(25, PLAYOFF_GAMES * years) : Math.min(CAREER_GAMES, 41 * years);
      sql.push("games >= " + games);
      words.push(games + " games");
    } else if (plan.stage === "playoffs") {
      sql.push("games >= " + PLAYOFF_GAMES);
      words.push(PLAYOFF_GAMES + " games");
    } else if (team) {
      sql.push("games >= 0.4 * season_games");
      words.push("40% of the season's games");
    } else {
      const only = new Set(averages).size === 1 && !fewest ? QUALIFYING_TOTAL[averages[0]] : undefined;
      sql.push(only ? "(games >= 0.7 * season_games OR " + averages[0] + " >= " + only + " * season_games / 82.0)" : "games >= 0.7 * season_games");
      words.push("70% of the season's games" + (only ? " or " + only + " " + averages[0] : ""));
    }
  }
  for (const stat of rates) {
    const [column, makes, word] = QUALIFYING_MAKES[stat];
    if (words.some((w) => w.endsWith(word))) continue;
    if (plan.combine) {
      const needed = Math.round(makes * (plan.stage === "playoffs" ? PLAYOFF_SHARE : 1) * Math.min(6, Math.max(1, years / 2)));
      sql.push(column + " >= " + needed);
      words.push(needed + " " + word);
    } else {
      const share = plan.stage === "playoffs" ? PLAYOFF_SHARE : team ? 0.4 : 1;
      const needed = Math.round(makes * share);
      const eras = stat === "three_pct" && plan.stage === "regular" ? FEWER_THREES : [];
      const bar = eras.length ? "(CASE " + eras.map(([from, to, n]) => "WHEN season BETWEEN " + from + " AND " + to + " THEN " + Math.round(n * share)).join(" ") + " ELSE " + needed + " END)" : String(needed);
      sql.push(column + " >= " + bar + (plan.stage === "playoffs" ? "" : " * season_games / 82.0"));
      const bars = [...new Set(seasonsCovered(plan).map((season) => Math.round((eras.find(([from, to]) => season >= from && season <= to)?.[2] ?? makes) * share)))];
      words.push((bars.length > 1 ? Math.min(...bars) + " to " : "") + Math.max(...bars) + " " + word);
    }
  }
  return { sql, words };
}

export function playerQuery(plan: Plan): Query {
  const where = ["s.stage = ?"];
  const values: (string | number)[] = [plan.stage];
  if (plan.teamKeys.length) {
    where.push("s.team_key IN (" + marks(plan.teamKeys.length) + ")");
    values.push(...plan.teamKeys);
  } else if (plan.nicknames.length) {
    where.push("s.team_key IN (SELECT team_key FROM ask_team_seasons WHERE nickname IN (" + marks(plan.nicknames.length) + "))");
    values.push(...plan.nicknames);
  } else {
    where.push("s.is_total = 1");
  }
  seasonWhere(plan, where, values);
  if (plan.players.length) {
    where.push("s.player_id IN (" + marks(plan.players.length) + ")");
    values.push(...plan.players.map((p) => p.id));
  }
  if (plan.position) {
    where.push("instr(p.positions, ?) > 0");
    values.push(plan.position);
  }
  const inner =
    "SELECT p.name AS name, p.started_earlier AS started_earlier, MIN(s.season) AS season, MAX(s.season) AS last_season, MAX(s.team) AS team," +
    " COUNT(DISTINCT s.season) AS seasons, MAX(s.season_games) AS season_games, " +
    [...SUMMED.map((c) => "SUM(s." + c + ") AS " + c), ...HIGHS.map((c) => "MAX(s." + c + ") AS " + c)].join(", ") +
    " FROM ask_player_seasons s JOIN ask_players p ON p.player_id = s.player_id WHERE " + where.join(" AND ") +
    " GROUP BY s.player_id" + (plan.combine ? "" : ", s.season");

  const outer = [...minimum(plan).sql];
  for (const f of plan.filters) {
    outer.push("ROUND(" + playerValue(f.stat, f.as) + ", " + (PLAYER_STATS[f.stat].kind === "rate" ? 3 : 1) + ") " + f.op + " ?");
    values.push(f.value);
  }
  const value = playerValue(plan.sort.stat, plan.sort.as);
  const direction = descending(plan.sort.order, PLAYER_STATS[plan.sort.stat].lowerIsBetter) ? "DESC" : "ASC";
  const sql =
    "SELECT *, COUNT(*) OVER () AS matches, RANK() OVER (ORDER BY " + value + " " + direction + ") AS place FROM (" + inner + ") WHERE " +
    [value + " IS NOT NULL", ...outer].join(" AND ") + " ORDER BY place, name, season LIMIT ?";
  values.push(plan.limit);
  return { sql, values };
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

const teamColumn = (stat: string) => (stat === "championships" ? "champion" : stat);

/** Across seasons, ratings and shooting are ranked against each team's own league. */
export function rankedByLeague(plan: Plan): boolean {
  const stat = TEAM_STATS[plan.sort.stat];
  if (!stat.z || plan.combine) return false;
  return plan.sort.as === "vs_league" || (stat.relative && (seasonsCovered(plan).length > 1 || plan.betterThan !== null));
}

export function teamQuery(plan: Plan): Query {
  const where: string[] = [];
  const values: (string | number)[] = [];
  const stat = TEAM_STATS[plan.sort.stat];
  const lower = stat.lowerIsBetter;
  const direction = descending(plan.sort.order, lower) ? "DESC" : "ASC";
  const value = plan.combine && plan.sort.stat === "win_pct" ? "1.0 * wins / (wins + losses)" : teamColumn(plan.sort.stat) + (rankedByLeague(plan) ? "_z" : "");

  if (plan.teamKeys.length && !plan.betterThan) {
    where.push("team_key IN (" + marks(plan.teamKeys.length) + ")");
    values.push(...plan.teamKeys);
  } else if (plan.nicknames.length) {
    where.push("nickname IN (" + marks(plan.nicknames.length) + ")");
    values.push(...plan.nicknames);
  }
  seasonWhere(plan, where, values);
  if (plan.champions !== null) where.push("champion = " + (plan.champions ? 1 : 0));
  if (plan.madePlayoffs !== null) where.push("made_playoffs = " + (plan.madePlayoffs ? 1 : 0));

  let from = "ask_team_seasons";
  const outer: string[] = [];
  if (plan.combine) {
    // A franchise goes by its latest name: with MAX(season), SQLite takes the other columns from that row.
    from = "(SELECT MAX(season) AS last_season, MIN(season) AS season, team, franchise_id, COUNT(*) AS seasons, SUM(wins) AS wins, SUM(losses) AS losses," +
      " SUM(champion) AS champion, SUM(playoff_wins) AS playoff_wins, SUM(playoff_losses) AS playoff_losses FROM ask_team_seasons" +
      (where.length ? " WHERE " + where.join(" AND ") : "") + " GROUP BY franchise_id)";
  } else {
    outer.push(...where);
  }
  for (const f of plan.filters) {
    const column = plan.combine && f.stat === "win_pct" ? "1.0 * wins / (wins + losses)" : teamColumn(f.stat) + (f.as === "vs_league" ? "_z" : "");
    const places = TEAM_STATS[f.stat].format === "percent" || f.as === "vs_league" ? 3 : 1;
    outer.push("ROUND(" + column + ", " + places + ") " + f.op + " ?");
    values.push(f.value);
  }
  if (plan.betterThan) {
    outer.push(value + (lower ? " < " : " > ") + "(SELECT " + value + " FROM ask_team_seasons WHERE team_key = ?)");
    values.push(plan.betterThan);
  }
  const sql =
    "SELECT *, COUNT(*) OVER () AS matches, RANK() OVER (ORDER BY " + value + " " + direction + ") AS place FROM " + from +
    (outer.length ? " WHERE " + outer.join(" AND ") : "") + " ORDER BY place, season, team LIMIT ?";
  values.push(plan.limit);
  return { sql, values };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const num = (row: Row, column: string) => Number(row[column]);
const percent = (x: number) => fixed(x * 100, 1) + "%";

function playerPart(row: Row, stat: string, as: As): string {
  const s = PLAYER_STATS[stat];
  const games = num(row, "games");
  if (stat === "games") return games + " games";
  if (s.kind === "high") return num(row, s.sql) + " " + s.label + " in the best single game";
  if (s.kind === "sum") {
    const total = fixed(num(row, s.sql), 0);
    const average = fixed(num(row, s.sql) / games, 1);
    return as === "per_game" ? average + " " + s.label + " per game (" + total + " in " + games + " games)" : total + " " + s.label + " (" + average + " per game)";
  }
  if (s.detail) return percent(num(row, s.detail[0]) / num(row, s.detail[1])) + " " + s.short + " (" + num(row, s.detail[0]) + " of " + num(row, s.detail[1]) + ")";
  const tried = num(row, "fg_attempted");
  const value = stat === "true_shooting" ? num(row, "points") / (2 * (tried + 0.44 * num(row, "ft_attempted"))) : (num(row, "fg_made") + 0.5 * num(row, "threes_made")) / tried;
  return percent(value) + " " + s.short;
}

/** The rest of a player's line, for the few rows where it helps: points, rebounds and assists a game, and shooting. */
function playerRest(row: Row, shown: string[]): string {
  const games = num(row, "games");
  const parts = ["points", "rebounds", "assists"].filter((c) => !shown.includes(c)).map((c) => fixed(num(row, c) / games, 1) + " " + c + " per game");
  if (!shown.includes("fg_pct") && num(row, "fg_attempted")) parts.push(percent(num(row, "fg_made") / num(row, "fg_attempted")) + " from the field");
  if (!shown.includes("three_pct") && num(row, "threes_attempted") >= 20) parts.push(percent(num(row, "threes_made") / num(row, "threes_attempted")) + " from three");
  return parts.join(", ");
}

const span = (first: number, last: number) => (first === last ? seasonLabel(first) : seasonLabel(first) + " to " + seasonLabel(last));

function playerRow(plan: Plan, row: Row, full: boolean): string {
  const seasons = num(row, "seasons");
  const who = plan.combine
    ? row.name + " (" + seasons + (seasons === 1 ? " season, " : " seasons, ") + span(num(row, "season"), num(row, "last_season")) + (row.started_earlier && !plan.range && !plan.seasons.length ? "; earlier seasons aren't in the data" : "") + ")"
    : row.name + ", " + seasonLabel(num(row, "season")) + " " + row.team;
  const parts = [playerPart(row, plan.sort.stat, plan.sort.as)];
  const shown = [plan.sort.stat];
  for (const f of plan.filters) {
    if (shown.includes(f.stat)) continue;
    shown.push(f.stat);
    parts.push(playerPart(row, f.stat, f.as));
  }
  if (!parts[0].includes(" games") && !shown.includes("games")) parts.push(num(row, "games") + " games");
  if (full) parts.push(playerRest(row, shown));
  return who + ": " + parts.filter(Boolean).join("; ");
}

function teamValue(stat: string, x: number): string {
  const format = TEAM_STATS[stat].format;
  return format === "count" ? String(x) : format === "one" ? fixed(x, 1) : format === "signed" ? signed(x, 1) : percent(x);
}

function teamPart(row: Row, stat: string, combine: boolean): string {
  const s = TEAM_STATS[stat];
  if (combine && stat === "win_pct") return percent(num(row, "wins") / (num(row, "wins") + num(row, "losses"))) + " win %";
  const x = num(row, teamColumn(stat));
  if (s.format === "count") return x + " " + (x === 1 ? s.label.replace(/s$/, "") : s.label);
  const z = s.z && !combine ? " (" + signed(num(row, teamColumn(stat) + "_z"), 1) + " standard deviations from its league's average)" : "";
  return s.label + " " + teamValue(stat, x) + z;
}

function teamRow(plan: Plan, row: Row): string {
  const record = num(row, "wins") + DASH + num(row, "losses");
  const parts = [record + (plan.combine ? " in " + num(row, "seasons") + (num(row, "seasons") === 1 ? " season" : " seasons") : "")];
  const shown = new Set([plan.sort.stat, ...plan.filters.map((f) => f.stat)]);
  for (const stat of shown) if (stat !== "wins" && stat !== "losses" && !(stat === "championships" && !plan.combine)) parts.push(teamPart(row, stat, plan.combine));
  if (!plan.combine) parts.push(num(row, "champion") ? "won the championship" : num(row, "made_playoffs") ? "made the playoffs" : "missed the playoffs");
  return (plan.combine ? String(row.team) : seasonLabel(num(row, "season")) + " " + row.team) + ": " + parts.join("; ");
}

const WORDS: Record<Filter["op"], string> = { ">=": "at least ", "<=": "at most ", "=": "exactly ", ">": "more than ", "<": "less than " };

function filterWords(plan: Plan, f: Filter): string {
  if (plan.subject === "players") {
    const s = PLAYER_STATS[f.stat];
    if (s.kind === "rate") return WORDS[f.op] + percent(f.value) + " " + s.short;
    return WORDS[f.op] + f.value + " " + s.label + (s.kind === "high" ? " in a game" : f.as === "per_game" && f.stat !== "games" ? " per game" : "");
  }
  const label = TEAM_STATS[f.stat].label;
  if (f.as === "vs_league") {
    const side = f.value < 0 ? " below" : " above";
    const op = f.value < 0 ? ({ ">=": "<=", "<=": ">=", ">": "<", "<": ">", "=": "=" } as const)[f.op] : f.op;
    return label + " " + WORDS[op] + Math.abs(f.value) + " standard deviations" + side + " the league average";
  }
  return label + " " + WORDS[f.op] + teamValue(f.stat, f.value);
}

const POSITIONS = { G: "guards", F: "forwards", C: "centers" };

/** One line saying what was searched: the visitor sees it above the answer, so a misread question is visible. */
export function describe(plan: Plan, titles: (key: string) => string): string {
  const players = plan.subject === "players";
  const stat = players ? PLAYER_STATS[plan.sort.stat] : TEAM_STATS[plan.sort.stat];
  const who = plan.players.length ? plan.players.map((p) => p.name).join(", ") : players ? (plan.position ? POSITIONS[plan.position] : "players") : plan.combine ? "franchises" : "teams";
  const parts = [who.charAt(0).toUpperCase() + who.slice(1)];
  if (plan.teamKeys.length && !plan.betterThan) parts.push(plan.teamKeys.map(titles).join(", "));
  else {
    if (plan.nicknames.length) parts.push(plan.nicknames.join(", "));
    parts.push(plan.seasons.length ? plan.seasons.map(seasonLabel).join(", ") : span(...(plan.range ?? [FIRST_SEASON, LAST_SEASON])));
  }
  if (players) parts.push(plan.stage === "playoffs" ? "playoffs" : "regular season");
  if (plan.combine) parts.push("seasons added together");
  if (plan.champions !== null) parts.push(plan.champions ? "champions only" : "not champions");
  if (plan.madePlayoffs !== null) parts.push(plan.madePlayoffs ? "made the playoffs" : "missed the playoffs");
  for (const f of plan.filters) parts.push(filterWords(plan, f));
  const sorted = players && (stat as PlayerStat).kind === "sum" && plan.sort.stat !== "games" ? (plan.sort.as === "per_game" ? stat.label + " per game" : "total " + stat.label)
    : players && (stat as PlayerStat).kind === "high" ? stat.label + " in one game" : stat.label;
  if (plan.betterThan) parts.push("better " + stat.label + " than the " + titles(plan.betterThan));
  const down = descending(plan.sort.order, stat.lowerIsBetter);
  parts.push("sorted by " + sorted + ", " + (down ? "highest" : "lowest") + " first" + (!players && rankedByLeague(plan) ? ", each team against its own league" : ""));
  const min = players ? minimum(plan).words : [];
  const scaled = plan.stage === "regular" && !plan.combine && min.some((w) => w.includes("made") || w.includes(" or "));
  if (min.length) parts.push("minimum " + min.join(", ") + (scaled ? " over 82 games" : ""));
  return parts.join("; ");
}

/** Runs the search. The fact says what was searched, how many matched, and the rows in order. */
export async function search(db: D1Database, plan: Plan, titles: (key: string) => string): Promise<StatsResult> {
  const { sql, values } = plan.subject === "players" ? playerQuery(plan) : teamQuery(plan);
  const rows = (await db.prepare(sql).bind(...values).all<Row>()).results;
  const searched = describe(plan, titles);
  const head = "Stats search of the site's data (" + searched + "). ";
  if (!rows.length) return { searched, summary: null, fact: head + "Nothing matched." };
  const matches = num(rows[0], "matches");
  const full = plan.subject === "players" && (rows.length <= 5 || plan.players.length > 0);
  const lines = rows.map((row) => num(row, "place") + ". " + (plan.subject === "players" ? playerRow(plan, row, full) : teamRow(plan, row)) + ".");
  const count = matches + (matches === 1 ? " result" : " results") + (matches > rows.length ? ", the first " + rows.length + " listed" : "") + ":";
  return { searched, fact: [head + count, ...lines].join("\n"), summary: lines[0].replace(/^\d+\. /, "").replace(/\.$/, "") };
}

export function clampLimit(value: unknown): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_ROWS) : DEFAULT_ROWS;
}
