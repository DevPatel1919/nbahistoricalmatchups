// Mystery Opponent (F14): find the day's hidden team-season in eight guesses.
// The same team and the same hints for everyone, changing at local midnight.
// Every guess is saved at once, so a refresh never gives one back.

import { useEffect, useMemo, useRef, useState } from "react";
import { localDate } from "../../daily/day";
import { shortTeamLabel } from "../../daily/share";
import { track } from "../../lib/analytics";
import { formatRecord, fullTeamName } from "../../lib/dailyFormat";
import { loadMystery } from "../../lib/mysteryData";
import {
  MAX_GUESSES,
  clueFor,
  hintsUnlocked,
  outcomeOf,
  readStore,
  saveDay,
  shareText,
  statsFor,
  type Puzzle,
} from "../../mystery/game";
import type { IndexTeam } from "../../types";
import SearchPicker from "../SearchPicker";
import Countdown from "../daily/Countdown";
import ShareButton from "../daily/ShareButton";
import Jersey from "./Jersey";

type Load = { kind: "loading" } | { kind: "error" } | { kind: "closed" } | { kind: "ready"; puzzle: Puzzle };

export default function MysteryOpponent() {
  const [today, setToday] = useState(() => localDate(new Date()));
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    loadMystery(new Date())
      .then((puzzle): Load => (puzzle ? { kind: "ready", puzzle } : { kind: "closed" }))
      .catch((): Load => ({ kind: "error" }))
      .then((next) => {
        if (!cancelled) setLoad(next);
      });
    return () => {
      cancelled = true;
    };
  }, [today]);

  return (
    <div className="mystery">
      <h1>Mystery Opponent</h1>
      <p className="mystery__sub">One hidden NBA team a day. Who are you up against?</p>
      <div className="mystery__panel">
        {load.kind === "ready" ? (
          <MysteryGame key={load.puzzle.day.n} puzzle={load.puzzle} onNextPuzzle={() => setToday(localDate(new Date()))} />
        ) : (
          <p className="center-note">
            {load.kind === "loading" && (
              <>
                <span className="loading-dot" aria-hidden="true" /> Loading today's team&hellip;
              </>
            )}
            {load.kind === "closed" && "Today's team isn't ready yet. Check back soon."}
            {load.kind === "error" && "Couldn't load today's team. Check your connection and reload the page."}
          </p>
        )}
      </div>
    </div>
  );
}

function MysteryGame({ puzzle, onNextPuzzle }: { puzzle: Puzzle; onNextPuzzle: () => void }) {
  const { day, teams, answer } = puzzle;
  const [store, setStore] = useState(readStore);
  const guesses = store.days[day.n]?.guesses ?? [];
  const [picked, setPicked] = useState<IndexTeam | null>(null);
  const [help, setHelp] = useState(guesses.length === 0);
  // Only a game that ends here moves focus, never one already over when the page loads.
  const [endedHere, setEndedHere] = useState(false);
  const guessRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const outcome = outcomeOf(guesses, answer.key);
  const unlocked = hintsUnlocked(guesses, answer.key);
  const guessed = guesses.join();
  const open = useMemo(() => teams.filter((t) => !guessed.split(",").includes(t.key)), [teams, guessed]);
  const byKey = (key: string) => teams.find((t) => t.key === key)!;
  const left = MAX_GUESSES - guesses.length;

  useEffect(() => {
    if (picked) guessRef.current?.focus();
  }, [picked]);

  const focusSearch = () => window.setTimeout(() => searchRef.current?.querySelector("input")?.focus());

  const guess = () => {
    // Read the save again: another tab may have played since this page loaded.
    const saved = readStore().days[day.n]?.guesses ?? [];
    if (!picked || saved.includes(picked.key) || outcomeOf(saved, answer.key) !== "playing") {
      setStore(readStore());
      setPicked(null);
      return;
    }
    const next = [...saved, picked.key];
    const result = outcomeOf(next, answer.key);
    setStore(saveDay(day.n, { guesses: next, result: result === "playing" ? null : result }));
    setPicked(null);
    setHelp(false);
    if (next.length === 1) track({ name: "mystery_started" });
    if (result === "playing") focusSearch();
    else {
      setEndedHere(true);
      track({ name: "mystery_completed", outcome: result, guesses: next.length });
    }
  };

  const latest = guesses.length > 0 ? clueFor(puzzle, guesses[guesses.length - 1]) : null;
  const colorsKnown = day.hints.slice(0, unlocked).some((h) => h.kind === "colors");

  return (
    <>
      {outcome === "playing" ? (
        <>
          {help && <HowToPlay />}
          <div className="mystery-file">
            <div className="mystery-who">
              <Jersey
                kit={null}
                colors={colorsKnown ? day.answer.kit.c.map(([, hex]) => hex) : undefined}
                number="?"
                label={colorsKnown ? "Mystery jersey in the hidden team's colors" : "Mystery jersey"}
              />
              <div>
                <h2>Who is it?</h2>
                <p>
                  {guesses.length} of {MAX_GUESSES} guesses used
                </p>
              </div>
            </div>
            <ol className="mystery-hints" aria-label="Hints">
              {day.hints.map((hint, i) =>
                i < unlocked ? (
                  <li key={hint.kind} className={`is-open${i === unlocked - 1 ? " is-new" : ""}`}>
                    {hint.label}
                    <strong>
                      {hint.kind === "colors" && (
                        <span className="mystery-swatches" aria-hidden="true">
                          {day.answer.kit.c.map(([name, hex]) => (
                            <i key={name} style={{ background: hex }} />
                          ))}
                        </span>
                      )}
                      {hint.text}
                    </strong>
                  </li>
                ) : (
                  <li key={hint.kind}>
                    Hint {i + 1}
                    <strong>After guess {i + 1}</strong>
                  </li>
                ),
              )}
            </ol>
          </div>

          <div className="mystery-ask" ref={searchRef}>
            {picked ? (
              <>
                <button
                  type="button"
                  className="mystery-ask__picked"
                  aria-label={`${fullTeamName(picked)}. Change team`}
                  onClick={() => {
                    setPicked(null);
                    focusSearch();
                  }}
                >
                  <span>{fullTeamName(picked)}</span>
                  <span aria-hidden="true">Change</span>
                </button>
                <button type="button" className="btn btn--primary btn--big" ref={guessRef} onClick={guess}>
                  Guess
                </button>
              </>
            ) : (
              <SearchPicker teams={open} onSelect={setPicked} placeholder='Try "96 bulls" or "warriors"' />
            )}
          </div>
          <p className="mystery__left">
            <span>
              {left} {left === 1 ? "guess" : "guesses"} left
            </span>
            <button type="button" aria-expanded={help} onClick={() => setHelp(!help)}>
              How to play
            </button>
          </p>
        </>
      ) : (
        <Finish puzzle={puzzle} guesses={guesses} stats={statsFor(store, day.n)} focusOnMount={endedHere} onNextPuzzle={onNextPuzzle} />
      )}

      <p className="visually-hidden" role="status">
        {outcome === "playing" &&
          latest &&
          `The hidden team is ${strengthWords(latest.strength)} and played ${yearWords(latest.year)}. New hint. ${day.hints[unlocked - 1].label}: ${day.hints[unlocked - 1].text}.`}
      </p>

      {guesses.length > 0 && (
        <ol className="mystery-guesses" aria-label="Your guesses, newest first">
          {[...guesses].reverse().map((key) => (
            <GuessRow key={key} team={byKey(key)} clue={clueFor(puzzle, key)} />
          ))}
        </ol>
      )}
    </>
  );
}

const strengthWords = (strength: string) => (strength === "Even" ? "about even with your guess" : strength.toLowerCase());
const yearWords = (year: "same" | "later" | "earlier") => (year === "same" ? "in the same year" : year);

function GuessRow({ team, clue }: { team: IndexTeam; clue: ReturnType<typeof clueFor> }) {
  return (
    <li>
      <strong>{shortTeamLabel(team)}</strong>
      <span className="mystery-guesses__clues">
        {clue.correct ? (
          <span className="is-hit">Correct</span>
        ) : (
          <>
            {clue.franchise && <span className="is-hit">Right franchise</span>}
            <span className={clue.year === "same" ? "is-hit" : clue.nearYear ? "is-near" : undefined}>
              {clue.year === "same" ? "Same year" : clue.year === "later" ? "↑ Later" : "↓ Earlier"}
            </span>
            <span className={clue.strength === "Even" ? "is-near" : undefined}>{clue.strength}</span>
          </>
        )}
      </span>
    </li>
  );
}

function HowToPlay() {
  return (
    <ol className="mystery-how">
      <li>
        <strong>Guess a team</strong>
        Any NBA team since 1986. It plays the hidden team, which is always a champion, a big winner or a team with a star.
      </li>
      <li>
        <strong>Read the result</strong>
        See if the hidden team is stronger or weaker, earlier or later. Yellow means close.
      </li>
      <li>
        <strong>Get a hint</strong>
        Every miss unlocks a new one. You have {MAX_GUESSES} guesses.
      </li>
    </ol>
  );
}

interface FinishProps {
  puzzle: Puzzle;
  guesses: string[];
  stats: ReturnType<typeof statsFor>;
  focusOnMount: boolean;
  onNextPuzzle: () => void;
}

function Finish({ puzzle, guesses, stats, focusOnMount, onNextPuzzle }: FinishProps) {
  const { answer, day } = puzzle;
  const won = outcomeOf(guesses, answer.key) === "won";
  const headingRef = useRef<HTMLHeadingElement>(null);
  const text = shareText(puzzle, guesses, stats.streak);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus();
  }, [focusOnMount]);

  return (
    <>
      <section className={`mystery-finish${won ? "" : " mystery-finish--lost"}`} aria-labelledby="mystery-answer">
        <Jersey kit={day.answer.kit} number={String(answer.season % 100).padStart(2, "0")} label={`${fullTeamName(answer)} jersey`} />
        <div>
          <p>{won ? `You got it in ${guesses.length}.` : "Out of guesses. It was the"}</p>
          <h2 id="mystery-answer" ref={headingRef} tabIndex={-1}>
            {fullTeamName(answer)}
          </h2>
          <p>
            {formatRecord(answer.wins, answer.losses)}
            {day.answer.champion && ", NBA champions"}. Starting five: {day.answer.five.join(", ")}.
          </p>
          <pre>{text}</pre>
          <ShareButton text={text} />
        </div>
      </section>
      <dl className="mystery-stats">
        <div>
          <dt>Played</dt>
          <dd>{stats.played}</dd>
        </div>
        <div>
          <dt>Solved</dt>
          <dd>{stats.won}</dd>
        </div>
        <div>
          <dt>Day streak</dt>
          <dd>{stats.streak}</dd>
        </div>
      </dl>
      <Countdown onNextPuzzle={onNextPuzzle} />
    </>
  );
}
