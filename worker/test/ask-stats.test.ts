// F13 Session 9: the stats search. The rows below are a small made-up league, so the
// tests don't carry the real player database; scripts/check-ask-stats.mjs checks the real
// tables against known league leaders.

import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import indexFile from "../../frontend/public/data/index.json";
import { check } from "../src/ask/grounding";
import { Linker } from "../src/ask/linker";
import { findPlayer, linkAround, normalizeName, parseReply, PLANNER_PROMPT, readPlan, resetPlayers, statsSearch, worthPlanning } from "../src/ask/planner";
import type { AskDeps, ChatMessage } from "../src/ask/pipeline";
import { PLAYER_STATS, playerQuery, search, TEAM_STATS, teamQuery, type Plan, type Player } from "../src/ask/stats";

const db = env.ASK_DB as D1Database;
const linker = new Linker(indexFile.teams);
const titles = (key: string) => key;

const people = [
  { id: 1, name: "Ace Guard", positions: "G", first: 1990, last: 2005, started: 0, aliases: "ace" },
  { id: 2, name: "Big Center", positions: "C", first: 1986, last: 1991, started: 1, aliases: "" },
  { id: 3, name: "Hot Hand", positions: "GF", first: 2005, last: 2005, started: 0, aliases: "" },
  { id: 4, name: "Tim Same", positions: "G", first: 1990, last: 1991, started: 0, aliases: "" },
  { id: 5, name: "Tim Same Jr.", positions: "G", first: 2005, last: 2005, started: 0, aliases: "" },
  { id: 6, name: "Magic Johnson", positions: "G", first: 1990, last: 1991, started: 1, aliases: "magic|earvin johnson" },
];
type Line = { id: number; season: number; stage?: string; key: string; team: string; total?: number; games: number; points: number; assists: number; fgm?: number; fga?: number; high?: number };
const lines: Line[] = [
  { id: 1, season: 1990, key: "1990-suns", team: "Phoenix Suns", games: 80, points: 1600, assists: 800 },
  { id: 1, season: 2005, key: "2005-suns", team: "Phoenix Suns", games: 75, points: 1200, assists: 861, high: 48 },
  { id: 1, season: 2005, stage: "playoffs", key: "2005-suns", team: "Phoenix Suns", games: 15, points: 360, assists: 170 },
  { id: 2, season: 1990, key: "1990-lakers", team: "Los Angeles Lakers", games: 82, points: 2460, assists: 82, fgm: 1000, fga: 1900 },
  // Traded: a row for each team, and one for the season.
  { id: 2, season: 1991, key: "1991-lakers", team: "Los Angeles Lakers", total: 0, games: 40, points: 1000, assists: 40 },
  { id: 2, season: 1991, key: "1991-suns", team: "Phoenix Suns", total: 0, games: 40, points: 900, assists: 30 },
  { id: 2, season: 1991, key: "", team: "Los Angeles Lakers and Phoenix Suns", games: 80, points: 1900, assists: 70 },
  // Ten great games: no averages title.
  { id: 3, season: 2005, key: "2005-lakers", team: "Los Angeles Lakers", games: 10, points: 400, assists: 150, high: 60 },
  { id: 4, season: 1990, key: "1990-bulls", team: "Chicago Bulls", games: 70, points: 700, assists: 100 },
  { id: 5, season: 2005, key: "2005-bulls", team: "Chicago Bulls", games: 70, points: 690, assists: 90 },
  { id: 6, season: 1990, key: "1990-lakers", team: "Los Angeles Lakers", games: 79, points: 1700, assists: 900 },
];
const teams = [
  { key: "1991-suns", season: 1991, f: 2, team: "Phoenix Suns", nick: "Suns", wins: 1, losses: 81, champ: 0, drtg: 120, z: 3, pace: 99, pz: 0 },
  { key: "1990-lakers", season: 1990, f: 1, team: "Los Angeles Lakers", nick: "Lakers", wins: 63, losses: 19, champ: 0, drtg: 104, z: -1.2, pace: 96, pz: -1.1 },
  { key: "1990-suns", season: 1990, f: 2, team: "Phoenix Suns", nick: "Suns", wins: 54, losses: 28, champ: 0, drtg: 106, z: -0.5, pace: 103, pz: 1.0 },
  { key: "2005-suns", season: 2005, f: 2, team: "Phoenix Suns", nick: "Suns", wins: 62, losses: 20, champ: 0, drtg: 105, z: 0.3, pace: 98, pz: 2.4 },
  { key: "2005-spurs", season: 2005, f: 3, team: "San Antonio Spurs", nick: "Spurs", wins: 59, losses: 23, champ: 1, drtg: 97, z: -2.0, pace: 90, pz: -0.4 },
];

const plan = (over: Partial<Plan> = {}): Plan => ({
  subject: "players", stage: "regular", combine: false, sort: { stat: "points", as: "total", order: "most" }, filters: [], players: [], position: null,
  teamKeys: [], nicknames: [], range: null, seasons: [], champions: null, madePlayoffs: null, betterThan: null, minGames: null, limit: 5, ...over,
});
const player = (id: number): Player => {
  const p = people.find((x) => x.id === id) as (typeof people)[number];
  return { id, name: p.name, norm: normalizeName(p.name), aliases: p.aliases ? p.aliases.split("|") : [], first: p.first, last: p.last, points: 5000 - id, startedEarlier: p.started === 1 };
};
const list = people.map((p) => player(p.id));
const rows = (fact: string) => fact.split("\n").slice(1);
const find = async (p: Plan) => (await search(db, p, titles)).fact;
const empty = linker.link("");

function deps(reply: string): AskDeps & { asked: ChatMessage[][] } {
  const asked: ChatMessage[][] = [];
  const chat = async (messages: ChatMessage[]) => (asked.push(messages), { text: reply, neurons: 8 });
  return { asked, db, linker, titles: new Map(), chunks: new Map(), models: { chat } } as unknown as AskDeps & { asked: ChatMessage[][] };
}

beforeAll(async () => {
  const columns = (table: string) => db.prepare("SELECT name FROM pragma_table_info(?)").bind(table).all<{ name: string }>();
  const insert = async (table: string, records: Record<string, unknown>[]) => {
    const names = (await columns(table)).results.map((r) => r.name);
    await db.batch(records.map((r) => db.prepare("INSERT INTO " + table + " (" + names.join(",") + ") VALUES (" + names.map(() => "?").join(",") + ")").bind(...names.map((n) => r[n] ?? 0))));
  };
  await insert("ask_players", list.map((p, i) => ({ player_id: p.id, name: p.name, norm: p.norm, aliases: people[i].aliases, positions: people[i].positions, career_points: p.points, first_season: p.first, last_season: p.last, started_earlier: people[i].started })));
  await insert("ask_player_seasons", lines.map((l) => ({ player_id: l.id, season: l.season, stage: l.stage ?? "regular", team_key: l.key, team: l.team, is_total: l.total ?? 1, season_games: 82, minutes: l.games * 30, games: l.games, points: l.points, assists: l.assists, fg_made: l.fgm ?? 0, fg_attempted: l.fga ?? 0, high_points: l.high ?? 30 })));
  await insert("ask_team_seasons", teams.map((t) => ({ team_key: t.key, season: t.season, franchise_id: t.f, team: t.team, nickname: t.nick, wins: t.wins, losses: t.losses, champion: t.champ, made_playoffs: 1, playoff_wins: t.champ ? 16 : 5, playoff_losses: 4, win_pct: t.wins / 82, defensive_rating: t.drtg, defensive_rating_z: t.z, pace: t.pace, pace_z: t.pz })));
});

describe("player searches", () => {
  it("lists a season's leaders with the season's own numbers", async () => {
    const fact = await find(plan({ sort: { stat: "assists", as: "total", order: "most" }, seasons: [2005] }));
    expect(rows(fact)[0]).toContain("1. Ace Guard, 2004–05 Phoenix Suns: 861 assists (11.5 per game); 75 games");
    expect(fact).toContain("2004–05; regular season; sorted by total assists, highest first");
  });

  it("keeps a short hot streak out of averages, but not out of totals or for a named player", async () => {
    const average = { stat: "points", as: "per_game", order: "most" } as const;
    expect(await find(plan({ sort: average, seasons: [2005] }))).not.toContain("Hot Hand");
    expect(await find(plan({ sort: average, seasons: [2005], players: [player(3)] }))).toContain("40.0 points per game");
    expect(await find(plan({ sort: average, seasons: [2005], minGames: 10 }))).toContain("1. Hot Hand");
  });

  it("counts a traded player once across the league, and per team when a team is named", async () => {
    const all = rows(await find(plan({ seasons: [1991] })));
    expect(all).toHaveLength(1);
    expect(all[0]).toContain("Los Angeles Lakers and Phoenix Suns: 1900 points");
    expect(rows(await find(plan({ teamKeys: ["1991-suns"] })))[0]).toContain("Phoenix Suns: 900 points");
    expect(rows(await find(plan({ nicknames: ["Suns"], seasons: [1991] })))[0]).toContain("900 points");
  });

  it("adds seasons together, and says when a career starts before the data", async () => {
    const fact = await find(plan({ combine: true }));
    expect(rows(fact)[0]).toContain("1. Big Center (2 seasons, 1989–90 to 1990–91; earlier seasons aren't in the data): 4360 points");
    expect(rows(fact)[1]).toContain("2. Ace Guard (2 seasons");
  });

  it("applies filters, positions, playoffs and single-game highs, and counts every match", async () => {
    const thirty = { stat: "points", as: "per_game", op: ">=", value: 20 } as const;
    expect(await find(plan({ filters: [thirty], limit: 1 }))).toContain("4 results, the first 1 listed:");
    expect(rows(await find(plan({ position: "C" })))[0]).toContain("Big Center");
    expect(rows(await find(plan({ stage: "playoffs" })))[0]).toContain("360 points");
    expect(rows(await find(plan({ sort: { stat: "high_points", as: "total", order: "most" } })))[0]).toContain("60 points in the best single game");
    expect(rows(await find(plan({ sort: { stat: "fg_pct", as: "total", order: "best" } })))[0]).toContain("52.6% from the field (1000 of 1900)");
    expect(await find(plan({ filters: [{ ...thirty, value: 99 }] }))).toContain("Nothing matched.");
  });

  it("writes facts the grounding check accepts, with or without commas", async () => {
    const fact = await find(plan({ seasons: [1990] }));
    for (const points of ["2460", "2,460"]) expect(check("Big Center led with " + points + " points [F1].", { F1: fact }).ok).toBe(true);
    expect(check("Big Center led with 2,461 points [F1].", { F1: fact }).ok).toBe(false);
  });
});

describe("team searches", () => {
  const team = (over: Partial<Plan>) => plan({ subject: "teams", ...over });
  const defence = { stat: "defensive_rating", as: "total", order: "best" } as const;

  it("filters on any combination", async () => {
    const fact = await find(team({ sort: { stat: "wins", as: "total", order: "most" }, filters: [{ stat: "wins", as: "total", op: ">=", value: 60 }, { stat: "pace", as: "vs_league", op: "<=", value: -0.5 }] }));
    expect(rows(fact)).toHaveLength(1);
    expect(rows(fact)[0]).toContain("1989–90 Los Angeles Lakers: 63–19; pace 96.0 (-1.1 standard deviations");
    expect(fact).toContain("pace at least 0.5 standard deviations below the league average");
  });

  it("ranks ratings against each season's league, lower being better for defence", async () => {
    expect(rows(await find(team({ sort: defence })))[0]).toContain("San Antonio Spurs");
    expect(rows(await find(team({ sort: { ...defence, order: "worst" } })))[0]).toContain("1990–91 Phoenix Suns");
  });

  it("finds the teams better than a named one", async () => {
    const got = rows(await find(team({ sort: defence, teamKeys: ["1990-suns"], betterThan: "1990-suns" })));
    expect(got.map((r) => r.slice(0, 12))).toEqual(["1. 2004–05 S", "2. 1989–90 L"]);
  });

  it("adds up franchises", async () => {
    const fact = await find(team({ combine: true, sort: { stat: "championships", as: "total", order: "most" } }));
    expect(rows(fact)[0]).toContain("San Antonio Spurs: 59–23 in 1 season; 1 championship");
    expect(rows(await find(team({ combine: true, sort: { stat: "wins", as: "total", order: "most" } })))[0]).toContain("Phoenix Suns: 117–129");
  });
});

describe("every stat in the catalogs", () => {
  it("runs, for either subject and every way of reading it", async () => {
    for (const stat of Object.keys(PLAYER_STATS)) {
      for (const as of ["total", "per_game"] as const) for (const combine of [false, true]) for (const order of ["best", "least"] as const) {
        const { sql, values } = playerQuery(plan({ sort: { stat, as, order }, combine, filters: [{ stat, as, op: ">=", value: 0 }] }));
        await db.prepare(sql).bind(...values).all();
      }
      await find(plan({ sort: { stat, as: "total", order: "most" } }));
    }
    for (const [stat, s] of Object.entries(TEAM_STATS)) {
      for (const as of s.z ? (["total", "vs_league"] as const) : (["total"] as const)) await find(plan({ subject: "teams", sort: { stat, as, order: "best" }, filters: [{ stat, as, op: ">=", value: -9 }] }));
      if (s.combined) await find(plan({ subject: "teams", combine: true, sort: { stat, as: "total", order: "most" }, filters: [{ stat, as: "total", op: ">=", value: 0 }] }));
    }
  });

  it("only ever reads, with every value bound", () => {
    const nasty = plan({ nicknames: ["x'; DROP TABLE ask_players;--"], filters: [{ stat: "points", as: "total", op: ">=", value: 7 }] });
    for (const q of [playerQuery(nasty), teamQuery({ ...nasty, subject: "teams" })]) {
      expect(q.sql.startsWith("SELECT")).toBe(true);
      expect(q.sql).not.toContain("DROP");
      expect((q.sql.match(/\?/g) ?? []).length).toBe(q.values.length);
    }
  });
});

describe("reading a plan", () => {
  const read = (raw: Record<string, unknown>, question = "") => readPlan(raw, linkAround(linker, question, list), list);
  const base = { subject: "players", sort: { stat: "assists", as: "total", order: "most" } };
  const planOf = (reading: ReturnType<typeof read>) => (reading as { plan: Plan }).plan;

  it("accepts every example in its own prompt", () => {
    const named = [...list, ...["Michael Jordan", "Kobe Bryant", "Tracy McGrady"].map((name) => ({ ...player(1), name, norm: normalizeName(name) }))];
    const examples = PLANNER_PROMPT.split("Examples:\n")[1].split("\n").map((line) => line.slice(line.indexOf("{")));
    expect(examples).toHaveLength(9);
    for (const json of examples.slice(0, -1)) expect(readPlan(parseReply(json) as Record<string, unknown>, empty, named), json).toHaveProperty("plan");
    expect(readPlan(parseReply(examples[8]) as Record<string, unknown>, empty, named)).toBeNull();
  });

  it("takes seasons from the question, not from the model", () => {
    expect(planOf(read({ ...base, from: 2006, to: 2006 }, "most assists in 2005"))).toMatchObject({ seasons: [2005], range: null });
    expect(planOf(read({ ...base, from: 2000, to: 2005 }, "most assists between 2000 and 2005"))).toMatchObject({ seasons: [], range: [2000, 2005] });
    expect(planOf(read({ ...base, from: 1990, to: 1999 }, "most assists in the 2000s"))).toMatchObject({ range: [2000, 2009] });
    expect(planOf(read({ ...base, from: 2022 }, "most assists in the last five seasons"))).toMatchObject({ range: [2022, 2026] });
  });

  it("refuses what isn't in the catalogs, rather than answer another question", () => {
    expect(read({ search: false })).toBeNull();
    expect(read({ ...base, sort: { stat: "points; DROP TABLE x" } })).toBeNull();
    expect(read({ ...base, sort: { stat: "constructor" } })).toBeNull();
    expect(read({ ...base, filters: [{ stat: "height", op: ">", value: 80 }] })).toBeNull();
    expect(read({ ...base, filters: [{ stat: "points", op: "LIKE", value: 80 }] })).toBeNull();
    expect(read({ subject: "teams", playoffs: true, sort: { stat: "pace" } })).toBeNull();
    expect(parseReply("no json here")).toBeNull();
    expect(parseReply('```json\n{"search":false}\n```')).toEqual({ search: false });
  });

  it("drops players the model guessed, and reads a team given as a player", () => {
    const guess = { ...base, players: ["Ace Guard", "Hot Hand"] };
    const ask = (raw: Record<string, unknown>, question: string) => planOf(readPlan(raw, linkAround(linker, question, list), list, question, linker));
    expect(ask(guess, "Who led the 2005 Suns in assists?").players).toEqual([]);
    expect(ask(guess, "Compare Guard's and Hand's assists").players).toHaveLength(2);
    expect(ask({ ...base, players: ["Ace Guard"] }, "How many assists did the old maestro have?").players).toHaveLength(1);
    expect(ask({ ...base, players: ["Los Angeles Lakers"] }, "most assists by a Laker")).toMatchObject({ players: [], nicknames: ["Lakers"] });
    expect(ask({ subject: "players", players: ["Ace Guard"] }, "Tell me about Ace Guard").sort).toMatchObject({ stat: "points", as: "per_game" });
  });

  it("doesn't let one guessed player stand in for the leader", () => {
    const ask = (question: string) => planOf(readPlan({ ...base, players: ["Ace Guard"] }, linkAround(linker, question, list), list, question, linker)).players.length;
    expect(ask("Who led the 2005 Suns in assists?")).toBe(0);
    expect(ask("Most assists by a guard?")).toBe(1); // "guard" is this player's surname
    expect(ask("Who had more assists, Ace Guard or the field?")).toBe(1);
  });

  it("reads percentages written either way", () => {
    for (const value of [40, 0.4, "40%"]) expect(planOf(read({ ...base, filters: [{ stat: "three_pct", op: ">=", value }] })).filters[0].value).toBe(0.4);
  });

  it("finds players by name, nickname, surname and suffix", () => {
    expect(findPlayer(list, "ACE", [])?.id).toBe(1);
    expect(findPlayer(list, "Guard", [])?.id).toBe(1);
    expect(findPlayer(list, "Tim Same", [])?.id).toBe(4);
    expect(findPlayer(list, "Tim Same Jr.", [])?.id).toBe(5);
    expect(findPlayer(list, "Tim Same", [2005])?.id).toBe(5);
    expect(normalizeName("Luka Dončić")).toBe("luka doncic");
    expect(normalizeName("Shaquille O’Neal")).toBe("shaquille oneal");
    expect(read({ ...base, players: ["Nobody Real"] })).toEqual({ missing: "Nobody Real" });
  });

  it("doesn't read a team into a player's name", () => {
    expect(linkAround(linker, "How many assists did Magic Johnson average in 1990?", list)).toMatchObject({ franchises: [], seasons: [1990] });
  });
});

describe("the whole search", () => {
  const reply = '{"subject":"players","sort":{"stat":"assists","as":"total","order":"most"}}';

  it("plans, searches and reports what it cost", async () => {
    resetPlayers();
    const d = deps(reply);
    const { result, neurons } = await statsSearch(d, "Who had the most assists in 2005?");
    expect(neurons).toBe(8);
    expect(result?.summary).toContain("Ace Guard");
    expect(result?.searched).toBe("Players; 2004–05; regular season; sorted by total assists, highest first");
    expect(d.asked[0][1].content).toBe("<named>2004-05</named>\n<question>Who had the most assists in 2005?</question>");
  });

  it("reads a matchup page's question as about its two teams, unless it names others", async () => {
    const page = { a: "2005-suns", b: "1990-bulls" };
    expect((await statsSearch(deps(reply), "Who had the most assists?", page)).result?.searched).toContain("2005-suns, 1990-bulls");
    expect((await statsSearch(deps(reply), "Who had the most assists ever?", page)).result?.searched).toContain("1985–86 to 2025–26");
    expect((await statsSearch(deps(reply), "Who had the most assists in 1990?", page)).result?.searched).toContain("1989–90");
  });

  it("spends nothing on questions that aren't about stats", async () => {
    const d = deps(reply);
    for (const q of ["How does the simulator work?", "Why does the simulator favour the '96 Bulls?", "Tell me about the 2004 Pistons"]) expect((await statsSearch(d, q)).neurons, q).toBe(0);
    expect(d.asked).toHaveLength(0);
    for (const q of ["Who led the league in scoring in 1990?", "How good was Big Center?", "slowest champions"]) expect(worthPlanning(q, list), q).toBe(true);
  });

  it("compares two players named in full even when the model won't", async () => {
    const { result } = await statsSearch(deps('{"search":false}'), "Who was better in 1990, Ace Guard or Big Center?");
    expect(result?.searched).toContain("Ace Guard, Big Center; 1989–90");
    expect((await statsSearch(deps('{"search":false}'), "Who was better in 1990, Ace Guard?")).result).toBeNull();
  });

  it("carries on without a search when the model's reply can't be used", async () => {
    for (const text of ["", "I think it was Ace", '{"search":false}', '{"subject":"players"}']) expect(await statsSearch(deps(text), "most assists in 2005")).toEqual({ result: null, neurons: 8 });
  });
});
