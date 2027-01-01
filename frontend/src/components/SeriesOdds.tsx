import type { IndexTeam } from "../types";
import type { HomeSide } from "../lib/homeCourt";

interface Props {
  teamA: IndexTeam;
  teamB: IndexTeam;
  /** Team A's best-of-7 win probability. */
  seriesP: number;
  /** The team with home-court advantage; null on a neutral court. */
  home: HomeSide;
}

export default function SeriesOdds({ teamA, teamB, seriesP, home }: Props) {
  const winnerIsA = seriesP >= 0.5;
  const winner = winnerIsA ? teamA : teamB;
  const seriesProb = winnerIsA ? seriesP : 1 - seriesP;
  const host = home === "a" ? teamA : home === "b" ? teamB : null;

  return (
    <div className="series-odds">
      <div className="series-odds__headline">
        In a best-of-7: {winner.city} {winner.name} win the series{" "}
        <strong className="tabular">{Math.round(seriesProb * 100)}%</strong> of the time.
      </div>
      <div className="series-odds__label">
        {host ? `${host.season} ${host.name} host 4 of the 7 games` : "Neutral court"}, each game independent
      </div>
    </div>
  );
}
