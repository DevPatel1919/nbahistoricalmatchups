// Loads Mystery Opponent's puzzle for a given moment (F14). Only that day's file
// is fetched; the page never asks for a later one.

import { puzzleStatus } from "../daily/day";
import { buildPuzzle, type MysteryDay, type MysteryMeta, type Puzzle } from "../mystery/game";
import { loadIndex } from "./dataLoader";

const BASE = `${import.meta.env.BASE_URL}data/mystery/`;

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error(`Failed to load ${path}: ${res.status}`);
  return (await res.json()) as T;
}

/** Today's puzzle in the player's own time zone, or null when there is none for that date. */
export async function loadMystery(now: Date): Promise<Puzzle | null> {
  const meta = await fetchJson<MysteryMeta>("meta.json");
  const status = puzzleStatus(meta, now);
  if (status.kind !== "ready") return null;
  const [index, day] = await Promise.all([loadIndex(), fetchJson<MysteryDay>(`days/${status.n}.json`)]);
  return buildPuzzle(day, index.teams);
}
