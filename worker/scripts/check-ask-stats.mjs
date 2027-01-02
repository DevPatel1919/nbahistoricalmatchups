// Runs Ask the Court's stats search over the real tables, without a model: known league
// leaders and records, each asked as the plan a question should become (F13 Session 9).
//
//   python scripts/build_ask_stats.py          # from the repo root; writes ask_stats.sql
//   node scripts/check-ask-stats.mjs           # from worker/
//   node scripts/check-ask-stats.mjs --show    # and print each fact

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const bundle = await build({
  stdin: { contents: 'export * from "./planner"; export * from "./stats"; export { Linker } from "./linker";', resolveDir: new URL("../src/ask/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), loader: "ts" },
  bundle: true, format: "esm", write: false, platform: "node",
});
const ask = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

const sqlite = new DatabaseSync(":memory:");
for (const name of ["0001_ask", "0002_ask_chat", "0003_ask_stats"]) sqlite.exec(read("worker/migrations-ask/" + name + ".sql"));
sqlite.exec(read("data/processed/rag/upload/ask_stats.sql"));
// The part of D1's interface the search uses.
const db = { prepare: (sql) => { const run = (values) => ({ bind: (...v) => run(v), all: async () => ({ results: sqlite.prepare(sql).all(...values) }) }); return run([]); } };

const index = JSON.parse(read("frontend/public/data/index.json"));
const linker = new ask.Linker(index.teams);
const titles = new Map(index.teams.map((t) => [t.key, ask.seasonName(t.season) + " " + t.city + " " + t.name]));

const sort = (stat, as = "total", order = "most") => ({ stat, as, order });
const players = (s, more = {}) => ({ subject: "players", sort: s, ...more });
const teams = (s, more = {}) => ({ subject: "teams", sort: s, ...more });
const at = (stat, op, value, as) => ({ stat, op, value, as });
const ppg = sort("points", "per_game");

// [question, plan, what the first result must say]. Players' are the NBA's published leaders; the two
// defence lists must agree with the site's own leaderboards (data/rag/corpus.jsonl).
const CASES = [
  ["most assists in 2005", players(sort("assists")), "Steve Nash, 2004–05 Phoenix Suns: 861 assists"],
  ["leading scorer in 1987", players(ppg), "Michael Jordan, 1986–87 Chicago Bulls: 37.1 points per game"],
  ["leading scorer in 1994", players(ppg), "David Robinson, 1993–94 San Antonio Spurs: 29.8"],
  ["leading scorer in 1999", players(ppg), "Allen Iverson, 1998–99 Philadelphia 76ers: 26.8"],
  ["leading scorer in 2006", players(ppg), "Kobe Bryant, 2005–06 Los Angeles Lakers: 35.4"],
  ["leading scorer in 2013", players(ppg), "Carmelo Anthony, 2012–13 New York Knicks: 28.7"],
  ["leading scorer in 2020", players(ppg), "James Harden, 2019–20 Houston Rockets: 34.3"],
  ["leading scorer in 2022", players(ppg), "Joel Embiid, 2021–22 Philadelphia 76ers: 30.6"],
  ["leading scorer in 2024", players(ppg), "Luka Doncic, 2023–24 Dallas Mavericks: 33.9"],
  ["rebounds per game leader 1992", players(sort("rebounds", "per_game")), "Dennis Rodman, 1991–92 Detroit Pistons: 18.7"],
  ["rebounds per game leader 2014", players(sort("rebounds", "per_game")), "DeAndre Jordan, 2013–14 Los Angeles Clippers: 13.6"],
  ["assists per game leader 1990", players(sort("assists", "per_game")), "John Stockton, 1989–90 Utah Jazz: 14.5"],
  ["assists per game leader 2001", players(sort("assists", "per_game")), "Jason Kidd, 2000–01 Phoenix Suns: 9.8"],
  ["steals per game leader 1986", players(sort("steals", "per_game")), "Alvin Robertson, 1985–86 San Antonio Spurs: 3.7"],
  ["blocks per game leader 1986", players(sort("blocks", "per_game")), "Manute Bol, 1985–86 Washington Bullets: 5.0"],
  ["best three point shooter 1995", players(sort("three_pct", "total", "best")), "Steve Kerr, 1994–95 Chicago Bulls: 52.4%"],
  ["best three point shooter 1997", players(sort("three_pct", "total", "best")), "Glen Rice, 1996–97 Charlotte Hornets: 47.0%"],
  ["best free throw shooter 2009", players(sort("ft_pct", "total", "best")), "Jose Calderon, 2008–09 Toronto Raptors: 98.1%"],
  ["best field goal percentage 2020", players(sort("fg_pct", "total", "best")), "Mitchell Robinson, 2019–20 New York Knicks: 74.2%"],
  ["most threes in a season", players(sort("threes_made")), "Stephen Curry, 2015–16 Golden State Warriors: 402"],
  ["most triple doubles in a season", players(sort("triple_doubles")), "Russell Westbrook, 2016–17 Oklahoma City Thunder: 42"],
  ["most points in a game", players(sort("high_points")), "81 points in the best single game|83 points in the best single game"],
  ["career assists", players(sort("assists"), { combine: true }), "John Stockton"],
  ["career playoff points", players(sort("points"), { combine: true, playoffs: true }), "LeBron James"],
  ["most points in the 1990s", players(sort("points"), { combine: true }), "Karl Malone"],
  ["Who led the 1996 Bulls in rebounds", players(sort("rebounds", "per_game")), "Dennis Rodman, 1995–96 Chicago Bulls: 14.9"],
  ["what did Jordan average in 1996", players(ppg, { players: ["Jordan"] }), "Michael Jordan, 1995–96 Chicago Bulls: 30.4"],
  ["50 40 90 with 25 points", players(ppg, { filters: [at("fg_pct", ">=", 0.5), at("three_pct", ">=", 0.4), at("ft_pct", ">=", 0.9), at("points", ">=", 25, "per_game")] }), "Stephen Curry, 2015–16|Kevin Durant|Larry Bird"],
  ["most wins ever", teams(sort("wins")), "2015–16 Golden State Warriors: 73–9"],
  ["fewest wins 2012", teams(sort("win_pct", undefined, "worst")), "2011–12 Charlotte Bobcats: 7–59"],
  ["60 wins and slow pace", teams(sort("wins"), { filters: [at("wins", ">=", 60), at("pace", "<=", -0.5, "vs_league")] }), "1991–92 Chicago Bulls: 67–15"],
  ["most titles", teams(sort("championships")), "Los Angeles Lakers"],
  ["best defence of the 2000s", teams(sort("defensive_rating", undefined, "best")), "2007–08 Boston Celtics: 66–16; defensive rating 98.0"],
  ["which 1990s teams had a better defence than the 2004 Pistons", teams(sort("defensive_rating", undefined, "best"), { better_than_named: true }), "1992–93 New York Knicks"],
];

const list = (await db.prepare("SELECT * FROM ask_players").all()).results.map((r) => ({
  id: r.player_id, name: r.name, norm: r.norm, aliases: r.aliases ? r.aliases.split("|") : [], first: r.first_season, last: r.last_season, points: r.career_points, startedEarlier: !!r.started_earlier,
}));
const show = process.argv.includes("--show");
let wrong = 0;
for (const [question, raw, expected] of CASES) {
  const reading = ask.readPlan(raw, ask.linkAround(linker, question, list), list);
  const { fact } = reading?.plan ? await ask.search(db, reading.plan, (k) => titles.get(k) ?? k) : { fact: "no plan" };
  const first = fact.split("\n")[1] ?? fact;
  const ok = expected.split("|").some((e) => first.includes(e)) && ask.worthPlanning(question, list);
  if (!ok) wrong += 1;
  if (show || !ok) console.log((ok ? "ok    " : "WRONG ") + question + "\n" + fact + "\n");
}
console.log(CASES.length - wrong + " of " + CASES.length + " right");
process.exitCode = wrong ? 1 : 0;
