import { useEffect, useRef, useState } from "react";
import type { Side } from "../../daily/types";
import { nextPickStep, seasonTeamName } from "../../lib/dailyFormat";
import type { Puzzle } from "../../lib/dailyPuzzle";
import DailyPickCard from "./DailyPickCard";

/** Long enough to see the card light up before the next game replaces it. */
const MOVE_ON_MS = 450;

interface Props {
  puzzle: Puzzle;
  picks: (Side | null)[];
  onPick: (game: number, side: Side) => void;
  onLockIn: () => void;
}

/**
 * Picking, one game at a time, then a review of all three. A tap on a team
 * moves on by itself; keyboard users choose with the radios and press Next.
 */
export default function DailyPicker({ puzzle, picks, onPick, onLockIn }: Props) {
  const total = puzzle.games.length;
  const [step, setStep] = useState(0);
  // False until the first move, so the page load doesn't steal focus.
  const [moved, setMoved] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const picksRef = useRef(picks);
  const reviewRef = useRef<HTMLHeadingElement>(null);
  const reviewing = step === total;
  const picked = picks.filter((p) => p !== null).length;

  useEffect(() => {
    picksRef.current = picks;
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (reviewing) reviewRef.current?.focus();
  }, [reviewing]);

  const goTo = (next: number) => {
    window.clearTimeout(timer.current);
    setMoved(true);
    setStep(next);
  };
  const handleTap = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => goTo(nextPickStep(picksRef.current, step)), MOVE_ON_MS);
  };

  return (
    <div className="daily-picker">
      <div className="daily-progress">
        <span className="daily-progress__bars" aria-hidden="true">
          {picks.map((p, i) => (
            <span key={i} className={`daily-progress__bar${p !== null ? " is-done" : ""}${i === step ? " is-current" : ""}`} />
          ))}
        </span>
        <span className="daily-progress__text" aria-live="polite">
          {picked} of {total} picked
        </span>
      </div>

      {reviewing ? (
        <section className="daily-review" aria-labelledby="daily-review-heading">
          <h2 id="daily-review-heading" ref={reviewRef} tabIndex={-1}>
            Your three winners
          </h2>
          <p className="daily-review__hint">Tap one to change it. Picks are final once you lock in.</p>
          {puzzle.games.map((g) => {
            const pick = picks[g.index];
            return (
              <button
                key={g.index}
                type="button"
                className={`daily-review__pick${pick === null ? "" : ` daily-review__pick--${pick === 0 ? "a" : "b"}`}`}
                onClick={() => goTo(g.index)}
              >
                <span className="daily-review__teams">
                  <span className="daily-review__winner">
                    {pick === null ? `Game ${g.index + 1}: no pick yet` : seasonTeamName(g.teams[pick])}
                  </span>
                  {pick !== null && <span>over the {seasonTeamName(g.teams[pick === 0 ? 1 : 0])}</span>}
                </span>
                <span className="daily-review__change">{pick === null ? "Pick" : "Change"}</span>
              </button>
            );
          })}
          <div className="daily-lock">
            <button type="button" className="btn btn--primary btn--big" disabled={picked < total} onClick={onLockIn}>
              Lock in picks
            </button>
            <p className="daily__fine">Then each game plays out, about 25 seconds a quarter. Skip ahead any time.</p>
          </div>
        </section>
      ) : (
        <>
          <DailyPickCard
            key={step}
            puzzleGame={puzzle.games[step]}
            pick={picks[step]}
            focusOnMount={moved}
            onPick={(side) => onPick(step, side)}
            onTap={handleTap}
          />
          <div className="daily-picker__nav">
            <button type="button" className="btn" disabled={step === 0} onClick={() => goTo(step - 1)}>
              Back
            </button>
            <button type="button" className="btn" disabled={picks[step] === null} onClick={() => goTo(step + 1)}>
              {step === total - 1 ? "Review picks" : "Next game"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
