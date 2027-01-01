import { Fragment, useEffect, useRef, type MouseEvent } from "react";
import type { Side } from "../../daily/types";
import { formatRecord, formatStatValue, fullTeamName, seasonLabel } from "../../lib/dailyFormat";
import type { CardTeam, PuzzleGame } from "../../lib/dailyPuzzle";

interface Props {
  puzzleGame: PuzzleGame;
  pick: Side | null;
  /** Move focus to the heading, after stepping here from another game. */
  focusOnMount: boolean;
  onPick: (side: Side) => void;
  /** A team was clicked or tapped (not chosen by keyboard), so the page may move on by itself. */
  onTap: () => void;
}

/**
 * One matchup before lock-in: two team cards, each a radio. Nothing the model
 * says (p, m, the simulated result) is read here.
 */
export default function DailyPickCard({ puzzleGame, pick, focusOnMount, onPick, onTap }: Props) {
  const { index, game, teams } = puzzleGame;
  const headingId = `daily-game-${index + 1}`;
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus();
  }, [focusOnMount]);

  return (
    <section className="daily-game" aria-labelledby={headingId}>
      <div className="daily-game__header">
        <h2 id={headingId} ref={headingRef} tabIndex={-1}>
          Game {index + 1}: who wins?
        </h2>
        {game.featured && <span className="daily-game__badge">Featured</span>}
      </div>
      <fieldset className="daily-game__teams">
        <legend className="visually-hidden">Pick the winner of game {index + 1}</legend>
        {([0, 1] as const).map((side) => (
          <Fragment key={side}>
            {side === 1 && (
              <span className="daily-game__or" aria-hidden="true">
                or
              </span>
            )}
            <TeamOption
              team={teams[side]}
              side={side}
              name={headingId}
              picked={pick === side}
              dimmed={pick !== null && pick !== side}
              onPick={() => onPick(side)}
              onTap={onTap}
            />
          </Fragment>
        ))}
      </fieldset>
    </section>
  );
}

function TeamOption({
  team,
  side,
  name,
  picked,
  dimmed,
  onPick,
  onTap,
}: {
  team: CardTeam;
  side: Side;
  name: string;
  picked: boolean;
  dimmed: boolean;
  onPick: () => void;
  onTap: () => void;
}) {
  // Clicking the label also clicks the radio inside it. Only the label's own
  // click is a tap; arrow keys and Space act on the radio and never move on.
  const handleClick = (e: MouseEvent<HTMLLabelElement>) => {
    if (!(e.target instanceof HTMLInputElement)) onTap();
  };
  // The whole card is the radio's label, so it is one big tap target; the
  // radio's accessible name stays short.
  return (
    <label
      className={`daily-team daily-team--${side === 0 ? "a" : "b"}${picked ? " is-picked" : ""}${dimmed ? " is-dimmed" : ""}`}
      onClick={handleClick}
    >
      <input
        type="radio"
        className="daily-team__radio"
        name={name}
        value={team.key}
        checked={picked}
        onChange={onPick}
        aria-label={`Pick the ${fullTeamName(team)}`}
      />
      <span className="daily-team__top">
        <span className="daily-team__title">
          <span className="daily-team__season">
            {seasonLabel(team.season)} {team.city}
          </span>
          <span className="daily-team__name">{team.name}</span>
        </span>
        <span className="daily-team__record scoreboard">{formatRecord(team.wins, team.losses)}</span>
      </span>
      <span className="daily-team__five">
        {team.starters.map((s) => (
          <span key={s.name} className="daily-starter">
            <span className="daily-starter__name">
              <span className="daily-starter__full">{s.name}</span>
              <span className="daily-starter__short" aria-hidden="true">
                {s.short}
              </span>
            </span>
            <span className="daily-starter__ppg tabular">{s.ppg.toFixed(1)} PPG</span>
            {[0, 1].map((i) => (
              <span key={i} className="daily-starter__sig tabular">
                {s.sig[i] && `${formatStatValue(s.sig[i].stat, s.sig[i].value)} ${s.sig[i].stat}`}
              </span>
            ))}
          </span>
        ))}
      </span>
      <span className="daily-team__pick" aria-hidden="true">
        {picked ? "Your pick" : `Pick the ${team.name}`}
      </span>
    </label>
  );
}
