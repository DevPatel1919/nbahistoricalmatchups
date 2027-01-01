import { beforeEach, describe, expect, it, vi } from "vitest";
import { addTurn, chatDay, citedSources, deleteChat, historyFor, loadAsk, MAX_CHATS, parseStore, type ChatTurn } from "../../src/lib/askChats";

// F13 Session 8: Ask the Court's chats, kept in this browser.

const source = (label: string) => ({ label, id: null, title: label, kind: "fact", text: label });
const turn = (question: string, answer = "Yes [F1]."): ChatTurn => ({ question, answer, sources: [source("F1"), source("C1")], grounded: true, fallback: false });

/** localStorage with room for `room` characters. */
function fakeStorage(room = Infinity) {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > room) throw new Error("QuotaExceededError");
      items.set(k, v);
    },
  };
}

beforeEach(() => void vi.stubGlobal("localStorage", fakeStorage()));

describe("the store", () => {
  it("keeps one browser id, and chats newest first", () => {
    const { clientId } = loadAsk();
    addTurn("a", turn("one"), 1);
    addTurn("b", turn("two"), 2);
    addTurn("a", turn("three"), 3);
    const store = loadAsk();
    expect(store.clientId).toBe(clientId);
    expect(store.chats.map((c) => [c.id, c.turns.map((t) => t.question)])).toEqual([["a", ["one", "three"]], ["b", ["two"]]]);
    expect(deleteChat("a").chats.map((c) => c.id)).toEqual(["b"]);
  });

  it("drops the oldest chats past the cap, or when storage is full", () => {
    for (let i = 0; i < MAX_CHATS + 2; i++) addTurn("c" + i, turn("q"), i);
    expect(loadAsk().chats).toHaveLength(MAX_CHATS);
    vi.stubGlobal("localStorage", fakeStorage(1200));
    for (let i = 0; i < 20; i++) addTurn("d" + i, turn("q".repeat(100)), 1000 + i);
    const ids = loadAsk().chats.map((c) => c.id);
    expect(ids[0]).toBe("d19");
    expect(ids.length).toBeLessThan(20);
  });

  it("ignores damaged data", () => {
    expect(parseStore("{")).toBeNull();
    expect(parseStore("null")).toBeNull();
    expect(parseStore(JSON.stringify({ clientId: "x", chats: [null, { id: "a", updatedAt: 1, turns: [] }, { id: "b", updatedAt: 1, turns: [turn("q")] }] }))?.chats.map((c) => c.id)).toEqual(["b"]);
  });
});

describe("turns", () => {
  it("keeps only the sources an answer cites", () => {
    const all = ["F1", "F2", "C1", "C2"].map(source);
    expect(citedSources("One [F1, 2]. Two [C2]. See [note].", all).map((s) => s.label)).toEqual(["F1", "F2", "C2"]);
  });

  it("sends the last three, as they were read, without citation labels", () => {
    const turns = [turn("1"), turn("2"), { ...turn("3"), asked: "three" }, turn("4", "x".repeat(2000))];
    const history = historyFor(turns);
    expect(history.map((t) => t.question)).toEqual(["2", "three", "4"]);
    expect(history[0].answer).toBe("Yes.");
    expect(history[2].answer).toHaveLength(1000);
  });
});

it("names recent days", () => {
  const now = new Date(2027, 0, 1, 9).getTime();
  expect(chatDay(new Date(2027, 0, 1, 1).getTime(), now)).toBe("Today");
  expect(chatDay(new Date(2026, 11, 31, 23).getTime(), now)).toBe("Yesterday");
  expect(chatDay(new Date(2026, 11, 20).getTime(), now)).toContain("20");
});
