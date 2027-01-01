import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAX_GUESSES,
  buildPuzzle,
  clueFor,
  hintsUnlocked,
  outcomeOf,
  parseStore,
  shareText,
  statsFor,
  type MysteryDay,
  type MysteryStore,
} from "../../src/mystery/game";
import { jerseySvg, mysteryKit } from "../../src/mystery/jersey";
import type { IndexData } from "../../src/types";

const DATA = new URL("../../public/data/", import.meta.url);
const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, DATA), "utf8")) as T;
const { teams } = read<IndexData>("index.json");
const meta = read<{ launchDate: string; lastDay: number }>("mystery/meta.json");
const days = Array.from({ length: meta.lastDay }, (_, i) => read<MysteryDay>(`mystery/days/${i + 1}.json`));
const pool = read<{ teams: Record<string, unknown> }>("daily/teams.json").teams;

/** A real day for a known team, so the clues can be checked by hand. */
const puzzleFor = (key: string) => buildPuzzle(days.find((d) => d.answer.key === key)!, teams);
const store = (...finished: number[]): MysteryStore => ({
  days: Object.fromEntries(finished.map((n) => [n, { guesses: ["a"], result: "won" as const }])),
});

describe("the schedule", () => {
  it("has every day, matched to the team list, with seven different hints", () => {
    expect(readdirSync(new URL("mystery/days/", DATA))).toHaveLength(meta.lastDay);
    for (const day of days) {
      expect(() => buildPuzzle(day, teams)).not.toThrow();
      expect(pool[day.answer.key]).toBeDefined();
      const kinds = day.hints.map((h) => h.kind);
      expect(new Set(kinds).size).toBe(7);
      expect([...kinds.slice(0, 4)].sort()).toEqual(["conference", "decade", "focus", "title"]);
      expect(kinds.slice(4)).toContain("colors");
      expect(day.bands).toMatch(/^[0-4]*=[0-4]*$/);
    }
  });

  it("repeats no team until the pool runs out, and no franchise within a week", () => {
    const size = Object.keys(pool).length;
    expect(new Set(days.slice(0, size).map((d) => d.answer.key)).size).toBe(size);
    const franchise = days.map((d) => teams.find((t) => t.key === d.answer.key)!.franchiseId);
    const close = franchise.filter((f, i) => franchise.slice(Math.max(0, i - 6), i).includes(f));
    // The last days of a pass have few teams left to choose from.
    expect(close.length).toBeLessThanOrEqual(10);
  });

  it("shuffles the hints from day to day", () => {
    expect(new Set(days.map((d) => d.hints.map((h) => h.kind).join())).size).toBeGreaterThan(100);
  });

  it("matches the matchup odds: a band is the hidden team's strength against the guess", () => {
    for (const day of days.slice(0, 5)) {
      const { opponents } = read<{ opponents: Record<string, { p: number }> }>(`teams/${day.answer.key}.json`);
      teams.forEach((t, i) => {
        if (t.key === day.answer.key) return;
        const p = opponents[t.key].p;
        const expected = p > 0.65 ? "0" : p > 0.55 ? "1" : p >= 0.45 ? "2" : p >= 0.35 ? "3" : "4";
        expect(day.bands[i]).toBe(expected);
      });
    }
  });

  it("refuses a day built for a different team list", () => {
    expect(() => buildPuzzle(days[0], teams.slice(1))).toThrow(/does not match/);
  });
});

describe("clues", () => {
  const puzzle = puzzleFor("2017-warriors");

  it("describes the hidden team, compared with the guess", () => {
    expect(clueFor(puzzle, "2012-bobcats")).toMatchObject({ correct: false, year: "later", nearYear: false, strength: "Much stronger" });
    expect(clueFor(puzzle, "2018-warriors")).toMatchObject({ correct: false, franchise: true, year: "earlier", nearYear: true });
    expect(clueFor(puzzle, "2017-cavaliers")).toMatchObject({ franchise: false, year: "same" });
    expect(clueFor(puzzle, "2017-warriors").correct).toBe(true);
  });

  it("unlocks one hint a miss and ends at eight guesses", () => {
    const misses = teams.filter((t) => t.key !== "2017-warriors").slice(0, MAX_GUESSES).map((t) => t.key);
    expect(hintsUnlocked(misses.slice(0, 3), "2017-warriors")).toBe(3);
    expect(hintsUnlocked([...misses.slice(0, 2), "2017-warriors"], "2017-warriors")).toBe(2);
    expect(hintsUnlocked(misses, "2017-warriors")).toBe(7);
    expect(outcomeOf(misses.slice(0, 7), "2017-warriors")).toBe("playing");
    expect(outcomeOf(misses, "2017-warriors")).toBe("lost");
    expect(outcomeOf([...misses.slice(0, 7), "2017-warriors"], "2017-warriors")).toBe("won");
  });

  it("shares the squares without naming a team", () => {
    const text = shareText(puzzle, ["2012-bobcats", "2018-warriors", "2017-warriors"], 3);
    expect(text.split("\n")).toEqual([
      `Mystery Opponent #${puzzle.day.n} · 3/8`,
      "⬛⬛⬛",
      expect.stringMatching(/^🟩🟨/u),
      "🟩🟩🟩",
      "🔥 3",
      "courtofalltime.win",
    ]);
    expect(text).not.toMatch(/Warriors|Bobcats|2017/);
  });
});

describe("saved progress", () => {
  it("drops anything it can't read", () => {
    expect(parseStore("nope")).toEqual({ days: {} });
    expect(parseStore(null)).toEqual({ days: {} });
    const mixed = { days: { 1: { guesses: ["a"], result: "won" }, 2: { guesses: "x" }, x: { guesses: [] }, 3: null, 4: { guesses: [1] } } };
    expect(parseStore(JSON.stringify(mixed)).days).toEqual({ 1: { guesses: ["a"], result: "won" } });
  });

  it("counts a streak through today, forgiving one missed day", () => {
    expect(statsFor(store(), 5).streak).toBe(0);
    expect(statsFor(store(3, 4, 5), 5).streak).toBe(3);
    expect(statsFor(store(3, 4), 5).streak).toBe(2); // today not played yet
    expect(statsFor(store(2, 3, 5), 5).streak).toBe(3);
    expect(statsFor(store(1, 3, 5), 5).streak).toBe(2); // a second miss ends it
    expect(statsFor(store(1, 2), 5).streak).toBe(0);
  });
});

describe("jerseys", () => {
  it("draws every answer's jersey, and a mystery one that gives no name away", () => {
    for (const { answer } of days) {
      const svg = jerseySvg(answer.kit, "99", "x");
      expect(svg).toContain(answer.kit.w[0]);
      expect(svg).not.toMatch(/undefined|NaN/);
      const mystery = jerseySvg(mysteryKit(answer.kit.c.map(([, hex]) => hex)), "?", "x");
      expect(mystery).not.toContain("textPath");
      expect(mystery).not.toMatch(/undefined|NaN/);
    }
  });
});
