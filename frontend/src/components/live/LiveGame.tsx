import { useEffect, useMemo, useRef, useState } from "react";
import type { IndexTeam } from "../../types";
import { GAME_SECONDS } from "../../daily/sim";
import { clockText, oddsLine } from "../../lib/dailyFormat";
import {
  PLAYBACK_MS,
  QUARTER_MS,
  gameTimeAt,
  nextQuarterAt,
  playbackAt,
  quarterOf,
  quarterScores,
  shootingLines,
  simulateLiveGame,
  type LiveShot,
  type ShootingLine,
} from "../../lib/liveSim";
import LiveCourt from "./LiveCourt";

const TICK_MS = 40;
/** A background tab stops ticking; the game waits for it instead of jumping ahead. */
const MAX_STEP_MS = 250;

interface Props {
  teamA: IndexTeam;
  teamB: IndexTeam;
  /** Team A's win chance and projected margin, as shown on the page. */
  p: number;
  m: number;
  /** Tip off at once, rather than behind a button. */
  autoStart: boolean;
  /** Called each time a game reaches its final, played or skipped. */
  onFinal: () => void;
}

const newSeed = () => `${Date.now()}:${Math.random()}`;
const prefersStill = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const teamLabel = (team: IndexTeam) => `${team.season} ${team.name}`;

/** Plays one fresh simulated game on the court, about 25 seconds a quarter. Every run is a new game. */
export default function LiveGame({ teamA, teamB, p, m, autoStart, onFinal }: Props) {
  const [seed, setSeed] = useState<string | null>(() => (autoStart ? newSeed() : null));
  const [elapsed, setElapsed] = useState(0);
  const game = useMemo(() => (seed === null ? null : simulateLiveGame(teamA, teamB, p, m, seed)), [seed, teamA, teamB, p, m]);
  const over = elapsed >= PLAYBACK_MS;
  const playing = game !== null && !over;

  const finalRef = useRef<HTMLParagraphElement>(null);
  const skipped = useRef(false);
  const onFinalRef = useRef(onFinal);
  useEffect(() => {
    onFinalRef.current = onFinal;
  });

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const step = Math.min(MAX_STEP_MS, now - last);
      last = now;
      setElapsed((e) => e + step);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    if (!over) return;
    // The skip button that had focus is gone; carry on from the result.
    if (skipped.current) finalRef.current?.focus({ preventScroll: true });
    onFinalRef.current();
  }, [over]);

  const start = () => {
    skipped.current = false;
    setSeed(newSeed());
    setElapsed(prefersStill() ? PLAYBACK_MS : 0);
  };
  const skipTo = (at: number) => {
    skipped.current = true;
    setElapsed(at);
  };

  if (!game) {
    return (
      <div className="live-start">
        <button type="button" className="btn btn--primary btn--big" onClick={start}>
          Simulate this game
        </button>
      </div>
    );
  }

  const teams = [teamA, teamB];
  const t = gameTimeAt(elapsed);
  const landed = over ? game.shots.length : landedBy(game.shots, elapsed);
  const soFar = game.shots.slice(0, landed);
  const score = landed ? soFar[landed - 1].score : [0, 0];
  const lines = shootingLines(soFar);
  const quarters = quarterScores(soFar);
  const quarter = quarterOf(t);
  // Between quarters the clock sits at 720, 1440 or 2160, which already belongs to the next one.
  const resting = !over && t > 0 && t % (GAME_SECONDS / 4) === 0;
  const played = resting ? quarter - 1 : quarter;
  const clock = over ? "Final" : resting ? (quarter === 2 ? "Halftime" : `End Q${quarter}`) : clockText(Math.floor(t));

  const winner = teams[game.winner];
  const winnerLine = `${teamLabel(winner)} win ${game.final[game.winner]}–${game.final[1 - game.winner]}.`;
  const spokenScore = `${teamLabel(teamA)} ${score[0]}, ${teamLabel(teamB)} ${score[1]}.`;
  const announcement = over
    ? ""
    : elapsed < QUARTER_MS
      ? `Simulated game under way: ${teamLabel(teamA)} against ${teamLabel(teamB)}.`
      : resting
        ? `${clock}: ${spokenScore}`
        : "";

  return (
    <section className="live-game" aria-label="Simulated game">
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      <div className="live-board">
        {([0, 1] as const).map((side) => (
          <div key={side} className={`live-board__team live-board__team--${side === 0 ? "a" : "b"}${over && game.winner !== side ? " is-loser" : ""}`}>
            <span className="live-board__name">{teamLabel(teams[side])}</span>
            <span className="live-board__points scoreboard">{score[side]}</span>
            <span className="live-board__line tabular">{lineText(lines[side])}</span>
          </div>
        ))}
        <div className="live-board__clock scoreboard">{clock}</div>
        <LiveCourt key={seed} shots={game.shots} landed={landed} elapsed={elapsed} quarter={over ? null : played} />
        <div className="live-board__key">
          <span className="live-key live-key--made">Made</span>
          <span className="live-key live-key--missed">Missed</span>
        </div>
      </div>

      {over ? (
        <div className="live-final">
          <p className="live-final__score" ref={finalRef} tabIndex={-1} role="status">
            {winnerLine}
          </p>
          <p>{oddsLine(p, game.winner, teamLabel(winner))}</p>
        </div>
      ) : null}

      <div className="picker-actions live-game__actions">
        {over ? (
          <button type="button" className="btn btn--big" onClick={start}>
            Simulate again
          </button>
        ) : (
          <>
            <button type="button" className="btn btn--primary btn--big" onClick={() => skipTo(PLAYBACK_MS)}>
              Skip to the result
            </button>
            {quarter < 3 && (
              <button type="button" className="btn btn--big" onClick={() => skipTo(nextQuarterAt(elapsed))}>
                Next quarter
              </button>
            )}
          </>
        )}
      </div>

      <table className="live-quarters tabular">
        <caption className="visually-hidden">Points by quarter</caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Team</span>
            </th>
            {[1, 2, 3, 4].map((q) => (
              <th key={q} scope="col">
                Q{q}
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {teams.map((team, side) => (
            <tr key={team.key}>
              <th scope="row">{teamLabel(team)}</th>
              {quarters.map((points, q) => (
                <td key={q}>{over || q <= played ? points[side] : "–"}</td>
              ))}
              <td>{score[side]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="live-game__label">
        One simulated game at the model's odds, so upsets happen. Shot spots are made up for this game, not taken from real shot charts.
      </p>
    </section>
  );
}

function landedBy(shots: readonly LiveShot[], elapsed: number): number {
  let lo = 0;
  let hi = shots.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (playbackAt(shots[mid].t) <= elapsed) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function lineText(line: ShootingLine): string {
  return `FG ${line.made}/${line.attempts} · 3PT ${line.threesMade}/${line.threes}`;
}
