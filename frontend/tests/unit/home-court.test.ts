import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { applyHomeCourt, bestOfSeven } from "../../src/lib/homeCourt";
import { seriesWinProbability } from "../../src/lib/series";
import { matchupCardData } from "../../src/share/cardData";
import type { IndexData, IndexTeam } from "../../src/types";

const index = JSON.parse(readFileSync(resolve(__dirname, "../../public/data/index.json"), "utf8")) as IndexData;
const effect = index.homeCourt!;

describe("applyHomeCourt", () => {
  it("leaves a neutral result alone, and does nothing without an effect", () => {
    const r = { p: 0.64, m: 5 };
    expect(applyHomeCourt(r, null, effect)).toBe(r);
    expect(applyHomeCourt(r, "a", null)).toBe(r);
  });

  it("gives the home side of an even matchup the model's learned edge", () => {
    const { p, m } = applyHomeCourt({ p: 0.5, m: 0 }, "a", effect);
    expect(p).toBeCloseTo(0.5891, 4);
    expect(m).toBeCloseTo(3.61, 10);
  });

  it("averages back to the neutral result and is the same seen from either team", () => {
    for (const p of [0.0004, 0.05, 0.3, 0.5, 0.644, 0.9, 0.9996]) {
      const home = applyHomeCourt({ p, m: 2 }, "a", effect);
      const away = applyHomeCourt({ p, m: 2 }, "b", effect);
      expect(home.p).toBeGreaterThan(p);
      expect(away.p).toBeLessThan(p);
      expect((home.p + away.p) / 2).toBeCloseTo(p, 10);
      expect((home.m + away.m) / 2).toBeCloseTo(2, 10);
      expect(1 - applyHomeCourt({ p: 1 - p, m: -2 }, "b", effect).p).toBeCloseTo(home.p, 10);
    }
  });

  it("keeps a certain result certain", () => {
    expect(applyHomeCourt({ p: 1, m: 40 }, "b", effect).p).toBe(1);
    expect(applyHomeCourt({ p: 0, m: -40 }, "a", effect).p).toBe(0);
  });
});

describe("bestOfSeven", () => {
  it("matches the neutral formula when home court is worth nothing", () => {
    expect(bestOfSeven({ p: 0.6, m: 0 }, "a", { oddsMultiplier: 1, margin: 0 })).toBeCloseTo(seriesWinProbability(0.6), 12);
    expect(bestOfSeven({ p: 0.6, m: 0 }, null, effect)).toBe(seriesWinProbability(0.6));
  });

  it("is worth far less than in one game, because the other team hosts three", () => {
    const series = bestOfSeven({ p: 0.5, m: 0 }, "a", effect);
    expect(series).toBeGreaterThan(0.5);
    expect(series).toBeLessThan(applyHomeCourt({ p: 0.5, m: 0 }, "a", effect).p);
    expect(series + bestOfSeven({ p: 0.5, m: 0 }, "b", effect)).toBeCloseTo(1, 12);
  });
});

it("the share card follows the venue, including when it flips the winner", () => {
  const [a, b] = index.teams as [IndexTeam, IndexTeam];
  const neutral = { p: 0.53, m: 1 };
  expect(matchupCardData(a, b, neutral)).toMatchObject({ winner: "a", venueText: "on a neutral court" });
  expect(matchupCardData(a, b, neutral, "a", effect)).toMatchObject({ winner: "a", venueText: "at home" });
  expect(matchupCardData(a, b, neutral, "b", effect)).toMatchObject({ winner: "b", venueText: "at home", marginText: "by about 3 pts" });
  expect(matchupCardData(a, b, { p: 0.9, m: 15 }, "b", effect)).toMatchObject({ winner: "a", venueText: "on the road" });
});
