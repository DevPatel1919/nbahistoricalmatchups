// Ask the Court's chats (F13 Session 8). They live in this browser only, under
// ct:ask:v1, with the random id the daily allowance is counted against. Every
// storage access is wrapped: with storage blocked, chats last until the page closes.

import type { AskSource, AskUsage } from "./askApi";

export type ChatTurn = {
  question: string;
  /** How a follow-up was read, when that differs from what was typed. */
  asked?: string;
  /** What the stats search looked for, when there was one. */
  searched?: string;
  answer: string;
  /** Only the sources the answer cites; the rest would fill the browser's storage. */
  sources: AskSource[];
  grounded: boolean;
  /** Built from a template, with no language model. */
  fallback: boolean;
};
export type Chat = { id: string; updatedAt: number; turns: ChatTurn[] };
export type AskStore = { clientId: string; chats: Chat[] };

const KEY = "ct:ask:v1";
export const MAX_CHATS = 50;
/** What the Worker accepts (worker/src/ask/conversation.ts). */
const HISTORY_TURNS = 3;
const HISTORY_QUESTION = 300;
const HISTORY_ANSWER = 1000;

let memory: AskStore | null = null;

function isTurn(value: unknown): value is ChatTurn {
  const t = value as ChatTurn | null;
  return typeof t === "object" && t !== null && typeof t.question === "string" && typeof t.answer === "string" && Array.isArray(t.sources);
}

function isChat(value: unknown): value is Chat {
  const c = value as Chat | null;
  return typeof c === "object" && c !== null && typeof c.id === "string" && typeof c.updatedAt === "number" && Array.isArray(c.turns) && c.turns.length > 0 && c.turns.every(isTurn);
}

/** Stored text as a store, newest chat first. Anything unreadable is dropped, not fatal. */
export function parseStore(raw: string | null): AskStore | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as AskStore | null;
    if (!value || typeof value.clientId !== "string" || !Array.isArray(value.chats)) return null;
    return { clientId: value.clientId, chats: value.chats.filter(isChat).sort((a, b) => b.updatedAt - a.updatedAt) };
  } catch {
    return null;
  }
}

export function loadAsk(): AskStore {
  try {
    const stored = parseStore(localStorage.getItem(KEY));
    if (stored) return stored;
  } catch {
    // Storage is blocked; use this page's copy.
  }
  if (!memory) saveAsk({ clientId: crypto.randomUUID(), chats: [] });
  return memory as AskStore;
}

/** Saves, dropping the oldest chats if the browser is out of room. */
function saveAsk(store: AskStore): AskStore {
  let chats = store.chats.slice(0, MAX_CHATS);
  for (;;) {
    memory = { ...store, chats };
    try {
      localStorage.setItem(KEY, JSON.stringify(memory));
      return memory;
    } catch {
      if (chats.length <= 1) return (memory = { ...store, chats: store.chats.slice(0, MAX_CHATS) });
      chats = chats.slice(0, -1);
    }
  }
}

export function citedSources(answer: string, sources: AskSource[]): AskSource[] {
  const cited = new Set([...answer.matchAll(/\[([^\]]+)\]/g)].flatMap((m) => {
    let letter = "F";
    return [...m[1].matchAll(/([FC]?)(\d+)/g)].map((item) => (letter = item[1] || letter) + item[2]);
  }));
  return sources.filter((s) => cited.has(s.label));
}

// Each change starts from what's stored now, so a second tab's chats survive it.

export function addTurn(chatId: string, turn: ChatTurn, now = Date.now()): AskStore {
  const store = loadAsk();
  const existing = store.chats.find((c) => c.id === chatId);
  const chat: Chat = { id: chatId, updatedAt: now, turns: [...(existing?.turns ?? []), { ...turn, sources: citedSources(turn.answer, turn.sources) }] };
  return saveAsk({ ...store, chats: [chat, ...store.chats.filter((c) => c.id !== chatId)] });
}

export function deleteChat(chatId: string): AskStore {
  const store = loadAsk();
  return saveAsk({ ...store, chats: store.chats.filter((c) => c.id !== chatId) });
}

export function deleteAllChats(): AskStore {
  return saveAsk({ ...loadAsk(), chats: [] });
}

/** The last few turns, as the Worker takes them: no citation labels, which mean nothing out of their answer. */
export function historyFor(turns: ChatTurn[]): { question: string; answer: string }[] {
  return turns.slice(-HISTORY_TURNS).map((t) => ({
    question: (t.asked ?? t.question).slice(0, HISTORY_QUESTION),
    answer: t.answer.replace(/\s*\[[FC]\d[^\]]*\]/g, "").slice(0, HISTORY_ANSWER),
  }));
}

/** "Today", "Yesterday", or "Dec 30" in the visitor's own time. */
export function chatDay(at: number, now = Date.now()): string {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** What's left today, in words. */
export function usageText(usage: AskUsage): string {
  if (usage.remaining > 0) return usage.remaining + (usage.remaining === 1 ? " question" : " questions") + " left today";
  const at = new Date(usage.resetsAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return "You've used today's questions. You get " + usage.limit + " more at " + at + ".";
}
