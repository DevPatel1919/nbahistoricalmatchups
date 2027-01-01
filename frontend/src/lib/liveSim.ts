// The live matchup simulation: one game between any two team-seasons, played
// possession by possession so the page can show every shot as it happens.
//
// The caller hands in {p, m} and a fresh seed for every run, so no two runs
// are alike. The winner keeps the model's honest odds: it is drawn once from
// p, then whole games are played out until one ends with that winner. Nothing
// inside a game is nudged, and over many runs team A wins exactly p of them.
// Ties are replayed, so there is no overtime.
//
// One simulated game is a sample, not a prediction (lib/margin.ts), and shot
// spots are generated from typical shooting zones, not real shot charts. The
// page must say both.
//
// This is not the Daily Three engine (daily/sim.ts), whose output is frozen.

import { GAME_SECONDS, QUARTER_SECONDS, type SimGame } from "../daily/sim";
import { createRng, type Rng } from "../tournament/prng";
import type { IndexTeam } from "../types";

export type LiveSide = 0 | 1;
export type LiveTeam = Pick<IndexTeam, "season" | "pace" | "offRating" | "defRating">;

/** A field-goal attempt or a trip to the line, in court feet: 94 by 50, team A shooting at the left basket. */
export type LiveShot = {
  /** Elapsed game seconds when the ball reaches the basket. Increasing through the game. */
  t: number;
  side: LiveSide;
  kind: "three" | "two" | "free-throws";
  /** For free throws, whether any went in. */
  made: boolean;
  points: number;
  x: number;
  y: number;
  /** Running score after this shot: [a, b]. */
  score: [number, number];
};

export type LiveGameResult = { winner: LiveSide; final: [number, number]; shots: LiveShot[] };

export type ShootingLine = { made: number; attempts: number; threesMade: number; threes: number };

export const COURT = { width: 94, height: 50, rimX: 5.25, rimY: 25 };

/**
 * Threes as a share of field-goal attempts by season, from 1986: the average
 * of the Daily Three pool's team rates for that season (data/daily/teams.json).
 */
const THREE_RATES = [
  0.04, 0.054, 0.057, 0.076, 0.082, 0.082, 0.089, 0.111, 0.131, 0.199, 0.219, 0.236, 0.17, 0.157, 0.158, 0.158, 0.207,
  0.182, 0.18, 0.211, 0.227, 0.225, 0.242, 0.239, 0.237, 0.232, 0.241, 0.256, 0.279, 0.314, 0.304, 0.337, 0.369, 0.399,
  0.423, 0.41, 0.411, 0.42, 0.398, 0.429, 0.414,
];
const FIRST_RATE_SEASON = 1986;

// Typical possession outcomes. Only the make rates move, to fit each matchup.
const TURNOVER = 0.13;
const FOUL_TRIP = 0.11; // of scoring chances, two free throws
const FREE_THROW = 0.76;
const OFFENSIVE_REBOUND = 0.26;
const THREE_MAKE = 0.35;
/** Two-point zones: share of twos, base make rate, and distance from the rim in feet. */
const ZONES = [
  { share: 0.45, make: 0.6, near: 1, far: 4 },
  { share: 0.25, make: 0.42, near: 5, far: 12 },
  { share: 0.3, make: 0.41, near: 13, far: 21.5 },
];
const TWO_MAKE = ZONES.reduce((sum, z) => sum + z.share * z.make, 0);

/**
 * Independent possessions spread margins wider than real games do. A game is
 * kept with a chance that falls off with its distance from the projected
 * margin, which brings the spread to about 12 points, as in Daily Three.
 */
const MARGIN_KEEP_SD = 19;
const ATTEMPTS_PER_TILT = 200;
const EDGE_SECONDS = 12; // no shot this close to a quarter's start: its ball needs time to fly

export function threeRateFor(season: number): number {
  const i = Math.min(THREE_RATES.length - 1, Math.max(0, season - FIRST_RATE_SEASON));
  return THREE_RATES[i];
}

export function simulateLiveGame(teamA: LiveTeam, teamB: LiveTeam, p: number, m: number, seed: string): LiveGameResult {
  const rng = createRng(`live:${seed}`);
  const winner: LiveSide = rng() < p ? 0 : 1;

  const possessions = Math.round((teamA.pace + teamB.pace) / 2);
  const base = (teamA.offRating + teamA.defRating + teamB.offRating + teamB.defRating) / 400;
  const rates = [threeRateFor(teamA.season), threeRateFor(teamB.season)];

  let edge = m / possessions / 2; // points per possession either side of the average
  for (let attempt = 1; ; attempt++) {
    const scales = [makeScale(base + edge, rates[0]), makeScale(base - edge, rates[1])];
    const shots = playGame(rng, possessions, rates, scales);
    const final = shots.length ? shots[shots.length - 1].score : ([0, 0] as [number, number]);
    const margin = final[0] - final[1];
    const won = winner === 0 ? margin > 0 : margin < 0;
    const off = (margin - m) / MARGIN_KEEP_SD;
    if (won && rng() < Math.exp((-off * off) / 2)) return { winner, final, shots };
    // An upset so unlikely that no game has produced it: give the drawn winner a slightly better night.
    if (attempt % ATTEMPTS_PER_TILT === 0) edge += winner === 0 ? 0.02 : -0.02;
  }
}

/** Scales the make rates so a possession is worth `target` points on average. */
function makeScale(target: number, threeRate: number): number {
  const perChance = target / (1 - TURNOVER);
  const shotChance = 1 - FOUL_TRIP;
  const makes = threeRate * THREE_MAKE + (1 - threeRate) * TWO_MAKE;
  const points = 3 * threeRate * THREE_MAKE + 2 * (1 - threeRate) * TWO_MAKE;
  const again = shotChance * OFFENSIVE_REBOUND;
  // perChance = fouls + shotChance * k * points + again * (1 - k * makes) * perChance, solved for k.
  const k = (perChance * (1 - again) - FOUL_TRIP * 2 * FREE_THROW) / (shotChance * points - again * makes * perChance);
  return Math.min(1.5, Math.max(0.5, k));
}

function playGame(rng: Rng, possessions: number, rates: number[], scales: number[]): LiveShot[] {
  const shots: LiveShot[] = [];
  const score: [number, number] = [0, 0];
  const first: LiveSide = rng() < 0.5 ? 0 : 1;
  const turns = possessions * 2;
  for (let quarter = 0; quarter < 4; quarter++) {
    const from = Math.round((turns * quarter) / 4);
    const to = Math.round((turns * (quarter + 1)) / 4);
    const lengths = Array.from({ length: to - from }, () => 0.5 + rng());
    const perUnit = (QUARTER_SECONDS - EDGE_SECONDS) / lengths.reduce((a, b) => a + b, 0);
    let clock = quarter * QUARTER_SECONDS + EDGE_SECONDS;
    lengths.forEach((length, i) => {
      const side = ((first + from + i) % 2) as LiveSide;
      const chances = playPossession(rng, rates[side], scales[side]);
      const seconds = length * perUnit;
      chances.forEach((chance, c) => {
        score[side] += chance.points;
        // Shots fall in the back half of the possession, second chances after the first.
        const t = clock + seconds * (0.5 + (0.49 * (c + 1)) / chances.length);
        shots.push({ ...chance, x: side === 0 ? chance.x : COURT.width - chance.x, t, side, score: [score[0], score[1]] });
      });
      clock += seconds;
    });
  }
  return shots;
}

type Chance = Pick<LiveShot, "kind" | "made" | "points" | "x" | "y">;

/** One trip down the floor, as if shooting at the left basket. Empty for a turnover. */
function playPossession(rng: Rng, threeRate: number, scale: number): Chance[] {
  const chances: Chance[] = [];
  if (rng() < TURNOVER) return chances;
  for (;;) {
    if (rng() < FOUL_TRIP) {
      const points = Number(rng() < FREE_THROW) + Number(rng() < FREE_THROW);
      chances.push({ kind: "free-throws", made: points > 0, points, x: 19, y: COURT.rimY });
      return chances;
    }
    const three = rng() < threeRate;
    const zone = three ? null : pickZone(rng());
    const made = rng() < (zone ? zone.make : THREE_MAKE) * scale;
    const spot = zone ? twoSpot(rng, zone.near, zone.far) : threeSpot(rng);
    chances.push({ kind: three ? "three" : "two", made, points: made ? (three ? 3 : 2) : 0, ...spot });
    if (made || rng() >= OFFENSIVE_REBOUND) return chances;
  }
}

function pickZone(roll: number) {
  let left = roll;
  for (const zone of ZONES) {
    left -= zone.share;
    if (left < 0) return zone;
  }
  return ZONES[ZONES.length - 1];
}

function twoSpot(rng: Rng, near: number, far: number): { x: number; y: number } {
  const distance = near + (far - near) * rng();
  const angle = (rng() - 0.5) * Math.PI * 0.95;
  return { x: COURT.rimX + distance * Math.cos(angle), y: COURT.rimY + distance * Math.sin(angle) };
}

function threeSpot(rng: Rng): { x: number; y: number } {
  if (rng() < 0.24) {
    const y = 1.2 + 1.1 * rng();
    return { x: 2 + 10 * rng(), y: rng() < 0.5 ? y : COURT.height - y };
  }
  const distance = 24.6 + 2.8 * rng();
  const angle = (rng() - 0.5) * 2 * 1.05;
  return { x: COURT.rimX + distance * Math.cos(angle), y: COURT.rimY + distance * Math.sin(angle) };
}

/** Typical misses per make, for the court view of a Daily Three game. */
const MISSES_PER_TWO = 1;
const MISSES_PER_THREE = 1.8;

/**
 * A finished Daily Three game as shots for the court. Its engine decides only
 * the scoring plays, so this gives each one a spot and adds misses around
 * them. It never changes the score, the clock or the winner, and the same
 * puzzle always draws the same court.
 */
export function courtShots(sim: Pick<SimGame, "seed" | "plays">): LiveShot[] {
  const rng = createRng(`court:${sim.seed}`);
  const place = (side: LiveSide, kind: LiveShot["kind"]) => {
    const zone = pickZone(rng());
    const spot = kind === "free-throws" ? { x: 19, y: COURT.rimY } : kind === "three" ? threeSpot(rng) : twoSpot(rng, zone.near, zone.far);
    return side === 0 ? spot : { x: COURT.width - spot.x, y: spot.y };
  };
  const shots: Omit<LiveShot, "score">[] = sim.plays.map(({ t, side, kind, points }) => ({ t, side, kind, made: true, points, ...place(side, kind) }));
  for (const side of [0, 1] as const) {
    for (const [kind, perMake] of [["two", MISSES_PER_TWO], ["three", MISSES_PER_THREE]] as const) {
      const makes = sim.plays.filter((play) => play.side === side && play.kind === kind).length;
      const misses = Math.round(makes * perMake * (0.8 + 0.4 * rng()));
      for (let i = 0; i < misses; i++) {
        shots.push({ t: 1 + Math.floor(rng() * (GAME_SECONDS - 1)), side, kind, made: false, points: 0, ...place(side, kind) });
      }
    }
  }
  shots.sort((a, b) => a.t - b.t); // stable: scoring plays keep their order
  const score: [number, number] = [0, 0];
  return shots.map((shot) => {
    score[shot.side] += shot.points;
    return { ...shot, score: [score[0], score[1]] };
  });
}

/** Each team's shooting over the given shots: [a, b]. */
export function shootingLines(shots: readonly LiveShot[]): [ShootingLine, ShootingLine] {
  const lines: [ShootingLine, ShootingLine] = [
    { made: 0, attempts: 0, threesMade: 0, threes: 0 },
    { made: 0, attempts: 0, threesMade: 0, threes: 0 },
  ];
  for (const shot of shots) {
    if (shot.kind === "free-throws") continue;
    const line = lines[shot.side];
    line.attempts += 1;
    line.made += Number(shot.made);
    if (shot.kind === "three") {
      line.threes += 1;
      line.threesMade += Number(shot.made);
    }
  }
  return lines;
}

/** Points in each quarter: [a, b] per quarter. */
export function quarterScores(shots: readonly LiveShot[]): [number, number][] {
  const quarters: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]];
  for (const shot of shots) quarters[quarterOf(shot.t)][shot.side] += shot.points;
  return quarters;
}

/** 0-3. */
export function quarterOf(t: number): number {
  return Math.min(3, Math.floor(t / QUARTER_SECONDS));
}

// --- Playback: 25 real seconds a quarter, with a short break between them. ---

export const QUARTER_MS = 25_000;
export const BREAK_MS = 2_000;
export const PLAYBACK_MS = 4 * QUARTER_MS + 3 * BREAK_MS;

/** Game seconds on the clock after `elapsed` real milliseconds. The clock holds through a break. */
export function gameTimeAt(elapsed: number): number {
  if (elapsed >= PLAYBACK_MS) return GAME_SECONDS;
  const quarter = Math.floor(elapsed / (QUARTER_MS + BREAK_MS));
  const into = Math.min(QUARTER_MS, elapsed - quarter * (QUARTER_MS + BREAK_MS));
  return (quarter + into / QUARTER_MS) * QUARTER_SECONDS;
}

/** The real millisecond at which a shot taken at game second t lands. */
export function playbackAt(t: number): number {
  return (t / QUARTER_SECONDS) * QUARTER_MS + quarterOf(t) * BREAK_MS;
}

/** How many shots have landed after `elapsed` real milliseconds. */
export function landedBy(shots: readonly LiveShot[], elapsed: number): number {
  let lo = 0;
  let hi = shots.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (playbackAt(shots[mid].t) <= elapsed) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The quarter on court (0-3), and whether it has just ended and the clock is holding. */
export function periodAt(elapsed: number): { quarter: number; resting: boolean } {
  const quarter = Math.min(3, Math.floor(elapsed / (QUARTER_MS + BREAK_MS)));
  return { quarter, resting: quarter < 3 && elapsed - quarter * (QUARTER_MS + BREAK_MS) >= QUARTER_MS };
}

/** Skip quarter: the real time at which the quarter now playing (or just ended) gives way to the next. */
export function nextQuarterAt(elapsed: number): number {
  return Math.min(PLAYBACK_MS, (Math.floor(elapsed / (QUARTER_MS + BREAK_MS)) + 1) * (QUARTER_MS + BREAK_MS));
}
