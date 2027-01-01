// Home court. The exported results are neutral: each pair is scored with both
// teams at home and the two averaged. The model learned one fixed home edge
// from real games (index.json homeCourt), so a home result can be
// worked out from the neutral one without exporting every pair twice.
//
// With E = the team's odds before home court and k = the odds multiplier, the
// export averaged the home and away chances:
//   p = (Ek / (1 + Ek) + (E/k) / (1 + E/k)) / 2
// Solving for E is a quadratic; home odds are then E * k and away odds E / k.
// tests/test_release_integrity.py checks this formula against the model.
//
// Only arithmetic and Math.sqrt are used, so every browser gets the same bits
// and a seeded simulation can use the result.

import type { HomeCourtEffect, OpponentResult } from "../types";
import { seriesWinProbability } from "./series";

/** Which team is at home; null is a neutral court. */
export type HomeSide = "a" | "b" | null;

/** Team A's result with `home` at home, from A's exported neutral result. */
export function applyHomeCourt(
  neutral: OpponentResult,
  home: HomeSide,
  effect: HomeCourtEffect | null | undefined,
): OpponentResult {
  if (home === null || !effect) return neutral;
  const k = home === "a" ? effect.oddsMultiplier : 1 / effect.oddsMultiplier;
  const m = neutral.m + (home === "a" ? effect.margin : -effect.margin);
  const { p } = neutral;
  if (p <= 0 || p >= 1) return { p, m };
  const t = ((k + 1 / k) / 2) * (2 * p - 1);
  const odds = ((t + Math.sqrt(t * t + 4 * p * (1 - p))) / (2 * (1 - p))) * k;
  return { p: odds / (1 + odds), m };
}

/**
 * Team A's best-of-7 chance. On a neutral court every game has the same odds.
 * Otherwise `home` has home-court advantage: four of the seven games. The order
 * of the games does not change the answer, so this is the chance of winning at
 * least four if all seven were played.
 */
export function bestOfSeven(
  neutral: OpponentResult,
  home: HomeSide,
  effect: HomeCourtEffect | null | undefined,
): number {
  if (home === null || !effect) return seriesWinProbability(neutral.p);
  const atA = applyHomeCourt(neutral, "a", effect).p;
  const atB = applyHomeCourt(neutral, "b", effect).p;
  const gamesAtA = home === "a" ? 4 : 3;
  let wins = [1]; // wins[w]: chance A has won w games so far
  for (let game = 0; game < 7; game++) {
    const p = game < gamesAtA ? atA : atB;
    const next = new Array<number>(wins.length + 1).fill(0);
    wins.forEach((chance, w) => {
      next[w] += chance * (1 - p);
      next[w + 1] += chance * p;
    });
    wins = next;
  }
  return wins[4] + wins[5] + wins[6] + wins[7];
}
