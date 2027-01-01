import { describe, expect, it } from "vitest";
import {
  COURT, PLAYBACK_MS, QUARTER_MS, courtShots, gameTimeAt, nextQuarterAt, playbackAt, quarterScores, shootingLines, simulateLiveGame,
  type LiveTeam,
} from "../../src/lib/liveSim";
import type { SimPlay } from "../../src/daily/sim";

const BULLS: LiveTeam = { season: 1998, pace: 89, offRating: 107.7, defRating: 99.8 };
const WARRIORS: LiveTeam = { season: 2017, pace: 99.8, offRating: 115.6, defRating: 104 };
const play = (i: number | string, p = 0.644, m = 5) => simulateLiveGame(BULLS, WARRIORS, p, m, `test-${i}`);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe("live matchup simulation", () => {
  const games = Array.from({ length: 3000 }, (_, i) => play(i));

  it("keeps the model's odds", () => {
    expect(Math.abs(mean(games.map((g) => Number(g.winner === 0))) - 0.644)).toBeLessThan(0.03);
  });

  it("produces believable games", () => {
    const margins = games.map((g) => g.final[0] - g.final[1]);
    const sd = Math.sqrt(mean(margins.map((x) => (x - mean(margins)) ** 2)));
    const lines = games.map((g) => shootingLines(g.shots));
    const total = mean(games.map((g) => g.final[0] + g.final[1]));
    const fg = mean(lines.map(([a]) => a.made / a.attempts));
    const attempts = mean(lines.map(([a]) => a.attempts));
    const summary = { margin: mean(margins), sd, total, fg, attempts };
    expect(summary.margin, JSON.stringify(summary)).toBeGreaterThan(3);
    expect(summary.margin).toBeLessThan(8);
    expect(sd, JSON.stringify(summary)).toBeGreaterThan(10);
    expect(sd, JSON.stringify(summary)).toBeLessThan(14);
    expect(total, JSON.stringify(summary)).toBeGreaterThan(190);
    expect(total).toBeLessThan(212);
    expect(fg, JSON.stringify(summary)).toBeGreaterThan(0.42);
    expect(fg).toBeLessThan(0.53);
    expect(attempts, JSON.stringify(summary)).toBeGreaterThan(75);
    expect(attempts).toBeLessThan(95);
    // The 2017 side takes about twice the threes of the 1998 side.
    expect(mean(lines.map(([, b]) => b.threes))).toBeGreaterThan(1.6 * mean(lines.map(([a]) => a.threes)));
  });

  it("adds up, stays in order, and keeps every shot on its own half of the court", () => {
    for (const game of games.slice(0, 200)) {
      const score = [0, 0];
      let last = 0;
      for (const shot of game.shots) {
        score[shot.side] += shot.points;
        expect(shot.score).toEqual(score);
        expect(shot.t).toBeGreaterThan(last);
        last = shot.t;
        const fromOwn = shot.side === 0 ? shot.x : COURT.width - shot.x;
        expect(fromOwn).toBeGreaterThan(0);
        expect(fromOwn).toBeLessThan(COURT.width / 2);
        expect(shot.y).toBeGreaterThan(0);
        expect(shot.y).toBeLessThan(COURT.height);
        const distance = Math.hypot(fromOwn - COURT.rimX, shot.y - COURT.rimY);
        const beyondArc = distance > 23.75 || Math.abs(shot.y - COURT.rimY) > 22;
        if (shot.kind !== "free-throws") expect(beyondArc).toBe(shot.kind === "three");
      }
      expect(last).toBeLessThan(2880);
      expect(score).toEqual(game.final);
      expect(game.final[game.winner]).toBeGreaterThan(game.final[1 - game.winner]);
      expect(quarterScores(game.shots).reduce((sum, q) => sum + q[0], 0)).toBe(game.final[0]);
    }
  });

  it("repeats for a seed and varies between seeds", () => {
    expect(play("same")).toEqual(play("same"));
    expect(play("one").shots).not.toEqual(play("two").shots);
  });

  it("finishes for extreme odds, even the impossible upset", () => {
    expect(play("sure", 1, 30).winner).toBe(0);
    expect(play("upset", 0, 30).winner).toBe(1);
  });
});

describe("a Daily Three game on the court", () => {
  const plays = [
    { t: 100, side: 0, kind: "two", points: 2, scorer: 0, score: [2, 0] },
    { t: 100, side: 1, kind: "three", points: 3, scorer: 1, score: [2, 3] },
    { t: 900, side: 1, kind: "free-throws", points: 1, scorer: 1, score: [2, 4] },
  ] satisfies SimPlay[];

  it("keeps every scoring play and only adds misses", () => {
    const shots = courtShots({ seed: "x", plays });
    expect(shots.filter((s) => s.made).map(({ t, side, kind, points, score }) => ({ t, side, kind, points, score }))).toEqual(
      plays.map(({ t, side, kind, points, score }) => ({ t, side, kind, points, score })),
    );
    expect(shots.some((s) => !s.made && s.points === 0)).toBe(true);
    expect(courtShots({ seed: "x", plays })).toEqual(shots);
  });
});

describe("playback", () => {
  it("takes 25 seconds a quarter and holds the clock through breaks", () => {
    expect(QUARTER_MS).toBe(25_000);
    expect(gameTimeAt(0)).toBe(0);
    expect(gameTimeAt(12_500)).toBe(360);
    expect(gameTimeAt(25_000)).toBe(720);
    expect(gameTimeAt(26_500)).toBe(720);
    expect(gameTimeAt(27_000)).toBe(720);
    expect(gameTimeAt(PLAYBACK_MS)).toBe(2880);
    for (const t of [30, 719, 721, 2000, 2879]) expect(gameTimeAt(playbackAt(t))).toBeCloseTo(t);
  });

  it("skips to the next quarter, then the final", () => {
    expect(nextQuarterAt(1_000)).toBe(27_000);
    expect(nextQuarterAt(26_000)).toBe(27_000);
    expect(nextQuarterAt(90_000)).toBe(PLAYBACK_MS);
  });
});
