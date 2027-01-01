// Mystery Opponent's rules (F14): clues, hints, saved progress, streak and share
// text. Pure apart from the two storage functions. Data contract:
// scripts/build_mystery_schedule.py.

import type { IndexTeam } from "../types";
import type { Kit } from "./jersey";

export const MAX_GUESSES = 8;
export const SHARE_URL = "courtofalltime.win";
/** A guess this many seasons off or closer gets the "near" year clue. */
export const NEAR_SEASONS = 3;

/** public/data/mystery/meta.json */
export type MysteryMeta = { launchDate: string; lastDay: number };

export type Hint = { kind: string; label: string; text: string };

/** public/data/mystery/days/<n>.json */
export type MysteryDay = {
  n: number;
  date: string;
  answer: { key: string; champion: boolean; five: string[]; kit: Kit };
  /** Seven, one per miss. */
  hints: Hint[];
  /** One character per index.json team: "0" hidden team much stronger … "4" much weaker, "=" the answer. */
  bands: string;
};

export type Puzzle = { day: MysteryDay; teams: IndexTeam[]; answer: IndexTeam };

export function buildPuzzle(day: MysteryDay, teams: IndexTeam[]): Puzzle {
  const answer = teams.find((t) => t.key === day.answer.key);
  // bands is positional, so a day file built for another index.json must not be used.
  if (!answer || day.bands.length !== teams.length || day.bands.indexOf("=") !== teams.indexOf(answer)) {
    throw new Error(`Puzzle ${day.n} does not match the team list`);
  }
  return { day, teams, answer };
}

export const STRENGTH = ["Much stronger", "Stronger", "Even", "Weaker", "Much weaker"] as const;

/** What a guess says about the hidden team. */
export type Clue = {
  correct: boolean;
  franchise: boolean;
  year: "same" | "later" | "earlier";
  nearYear: boolean;
  strength: (typeof STRENGTH)[number];
};

export function clueFor({ day, teams, answer }: Puzzle, guessKey: string): Clue {
  const i = teams.findIndex((t) => t.key === guessKey);
  const guess = teams[i];
  if (!guess) throw new Error(`Unknown team ${guessKey}`);
  const gap = answer.season - guess.season;
  const correct = guessKey === answer.key;
  return {
    correct,
    franchise: guess.franchiseId === answer.franchiseId,
    year: gap === 0 ? "same" : gap > 0 ? "later" : "earlier",
    nearYear: Math.abs(gap) <= NEAR_SEASONS,
    strength: correct ? "Even" : STRENGTH[Number(day.bands[i])],
  };
}

export type Outcome = "playing" | "won" | "lost";

export function outcomeOf(guesses: string[], answerKey: string): Outcome {
  if (guesses.includes(answerKey)) return "won";
  return guesses.length >= MAX_GUESSES ? "lost" : "playing";
}

/** Every miss unlocks one hint. The last miss ends the game, so there are seven. */
export function hintsUnlocked(guesses: string[], answerKey: string): number {
  return Math.min(guesses.filter((g) => g !== answerKey).length, MAX_GUESSES - 1);
}

// --- Share text ------------------------------------------------------------

/** One row a guess: franchise, year, strength. Names no team. */
export function shareText(puzzle: Puzzle, guesses: string[], streak: number): string {
  const won = outcomeOf(guesses, puzzle.answer.key) === "won";
  const rows = guesses.map((g) => {
    const c = clueFor(puzzle, g);
    if (c.correct) return "🟩🟩🟩";
    const year = c.year === "same" ? "🟩" : c.nearYear ? "🟨" : "⬛";
    return (c.franchise ? "🟩" : "⬛") + year + (c.strength === "Even" ? "🟨" : "⬛");
  });
  return [
    `Mystery Opponent #${puzzle.day.n} · ${won ? guesses.length : "X"}/${MAX_GUESSES}`,
    ...rows,
    ...(streak > 1 ? [`🔥 ${streak}`] : []),
    SHARE_URL,
  ].join("\n");
}

// --- Saved progress --------------------------------------------------------

export const STORAGE_KEY = "ct:mystery:v1";

export type SavedDay = { guesses: string[]; result: Exclude<Outcome, "playing"> | null };
export type MysteryStore = { days: Record<string, SavedDay> };

/** Anything unreadable is dropped, so a damaged save never breaks the page. */
export function parseStore(raw: string | null): MysteryStore {
  const days: MysteryStore["days"] = {};
  try {
    const value = JSON.parse(raw ?? "null") as { days?: Record<string, unknown> } | null;
    for (const [n, day] of Object.entries(value?.days ?? {})) {
      const { guesses, result } = (day ?? {}) as Partial<SavedDay>;
      if (!/^[1-9]\d*$/.test(n) || !Array.isArray(guesses) || guesses.length > MAX_GUESSES) continue;
      if (!guesses.every((g) => typeof g === "string")) continue;
      days[n] = { guesses, result: result === "won" || result === "lost" ? result : null };
    }
  } catch {
    // Not JSON: start fresh.
  }
  return { days };
}

let memory: MysteryStore = { days: {} };

export function readStore(): MysteryStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== null) return parseStore(raw);
  } catch {
    // Storage blocked: the page keeps its own copy.
  }
  return memory;
}

export function saveDay(n: number, day: SavedDay): MysteryStore {
  const store = readStore();
  memory = { days: { ...store.days, [n]: day } };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Storage blocked: progress lasts for this page only.
  }
  return memory;
}

export type MysteryStats = { played: number; won: number; streak: number };

/**
 * The streak counts finished days, won or lost, up to today. An unfinished today
 * doesn't end it, and neither does one missed day.
 */
export function statsFor(store: MysteryStore, today: number): MysteryStats {
  const finished = Object.values(store.days).filter((d) => d.result !== null);
  const done = (n: number) => (store.days[n]?.result ?? null) !== null;
  let streak = 0;
  let forgiven = false;
  for (let n = done(today) ? today : today - 1; n >= 1; n--) {
    if (done(n)) streak++;
    else if (forgiven) break;
    else forgiven = true;
  }
  return { played: finished.length, won: finished.filter((d) => d.result === "won").length, streak };
}
