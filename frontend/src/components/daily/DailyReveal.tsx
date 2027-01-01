import { useEffect, useMemo, useRef, useState } from "react";
import { shortTeamLabel } from "../../daily/share";
import type { Side } from "../../daily/types";
import {
  REVEAL_START,
  SIMULATED_GAME_LABEL,
  advanceReveal,
  atFinal,
  clockText,
  fullTeamName,
  gameSecondsAt,
  oddsLine,
  playbackClock,
  playText,
  playsBy,
  scoreAfter,
  seasonTeamName,
  skipGame,
  skipQuarter,
} from "../../lib/dailyFormat";
import type { PuzzleGame } from "../../lib/dailyPuzzle";
import { courtShots, landedBy, periodAt } from "../../lib/liveSim";
import LiveCourt from "../live/LiveCourt";

const TICK_MS = 40;
/** A background tab stops ticking; the game waits for it instead of jumping ahead. */
const MAX_STEP_MS = 250;
const TICKER_LINES = 4;

interface Props {
  games: PuzzleGame[];
  picks: Side[];
  /** Called once every game has played, or on Skip all. */
  onDone: () => void;
}

/**
 * Plays the day's games one after another, about 25 seconds a quarter: a
 * scoreboard, the quarter clock, shots landing on the court, and the last few
 * scoring plays. The ticking
 * board is hidden from screen readers; a polite live region announces each
 * game's start and final instead.
 */
export default function DailyReveal({ games, picks, onDone }: Props) {
  const [clock, setClock] = useState(REVEAL_START);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (clock.done) return;
    let last = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const delta = Math.min(MAX_STEP_MS, now - last);
      last = now;
      setClock((c) => advanceReveal(c, delta, games.length));
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [clock.done, games.length]);

  useEffect(() => {
    if (clock.done) doneRef.current();
  }, [clock.done]);

  const current = games[clock.index];
  const { teams, sim, game } = current;
  const shots = useMemo(() => courtShots(sim), [sim]);
  const final = atFinal(clock);
  const { quarter } = periodAt(clock.elapsed);
  const t = final ? Infinity : gameSecondsAt(clock.elapsed);
  const shown = final ? sim.plays.length : playsBy(sim, t);
  const score = final ? sim.final : scoreAfter(sim, shown);
  const recent = sim.plays.slice(Math.max(0, shown - TICKER_LINES), shown).reverse();
  const pick = picks[clock.index];
  const right = pick === sim.winner;
  const isLast = clock.index === games.length - 1;

  const announcement = final
    ? `Game ${clock.index + 1} final: ${fullTeamName(teams[0])} ${sim.final[0]}, ${fullTeamName(teams[1])} ${sim.final[1]}. Your pick was ${right ? "right" : "wrong"}.`
    : `Game ${clock.index + 1} under way: ${fullTeamName(teams[0])} against ${fullTeamName(teams[1])}.`;

  return (
    <section className="daily-reveal" aria-labelledby="daily-reveal-heading">
      <div className="daily-game__header">
        <h2 id="daily-reveal-heading" ref={headingRef} tabIndex={-1}>
          Game {clock.index + 1} of {games.length}
          {game.featured && <span className="daily-game__badge">Featured</span>}
        </h2>
      </div>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      <div className="daily-board" aria-hidden="true">
        {([0, 1] as const).map((side) => (
          <div
            key={side}
            className={`daily-board__row daily-board__row--${side === 0 ? "a" : "b"}${final && sim.winner === side ? " is-winner" : ""}`}
          >
            <span className="daily-board__team">
              {shortTeamLabel(teams[side])}
              {pick === side && <span className="daily-board__picked">Your pick</span>}
            </span>
            <span className="daily-board__points scoreboard">{score[side]}</span>
          </div>
        ))}
        <div className="daily-board__clock scoreboard">{final ? "Final" : playbackClock(clock.elapsed)}</div>
        <LiveCourt
          key={clock.index}
          shots={shots}
          landed={final ? shots.length : landedBy(shots, clock.elapsed)}
          elapsed={clock.elapsed}
          quarter={final ? null : quarter}
        />
        <div className="live-board__key">
          <span className="live-key live-key--made">Made</span>
          <span className="live-key live-key--missed">Missed</span>
        </div>
      </div>

      <div className="picker-actions daily-reveal__actions">
        <button type="button" className="btn btn--primary btn--big" onClick={() => setClock((c) => skipGame(c, games.length))}>
          {final ? (isLast ? "See results" : "Next game") : "Skip"}
        </button>
        {!final && quarter < 3 && (
          <button type="button" className="btn" onClick={() => setClock(skipQuarter)}>
            Next quarter
          </button>
        )}
        <button type="button" className="btn" onClick={() => onDone()}>
          Skip all
        </button>
      </div>

      {final && (
        <div className="daily-reveal__final">
          <p className={`daily-reveal__verdict ${right ? "is-right" : "is-wrong"}`}>
            {right ? "You called it." : "Not this time."} Your pick was {right ? "right" : "wrong"}.
          </p>
          <p className="daily-final__odds">{oddsLine(game.p, sim.winner, seasonTeamName(teams[sim.winner]))}</p>
        </div>
      )}

      <ol className="daily-ticker" aria-hidden="true">
        {recent.map((play) => (
          <li key={`${play.t}-${play.side}-${play.score[0]}-${play.score[1]}`} className={`daily-ticker__play daily-ticker__play--${play.side === 0 ? "a" : "b"}`}>
            <span className="daily-ticker__clock tabular">{clockText(play.t)}</span>{" "}
            <span className="daily-ticker__team">{teams[play.side].name}</span> {playText(play, teams[play.side].starters)}
          </li>
        ))}
      </ol>

      <p className="daily-final__label">{SIMULATED_GAME_LABEL} Shot spots and misses are made up for the court, not taken from real shot charts.</p>
    </section>
  );
}
