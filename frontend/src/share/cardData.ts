// Builds share-card data from the same sources the pages use, so a card can
// never disagree with the result it advertises.

import type { BracketResult, TitleOddsResult } from "../tournament";
import type { HomeCourtEffect, IndexTeam, OpponentResult } from "../types";
import { formatMargin } from "../lib/margin";
import { applyHomeCourt, bestOfSeven, type HomeSide } from "../lib/homeCourt";
import type { CardTeam, MatchupCardData, TournamentCardData } from "./cards";

function cardTeam(team: IndexTeam): CardTeam {
  return {
    season: team.season,
    city: team.city,
    name: team.name,
    record: `${team.wins}-${team.losses}`,
    missedPlayoffs: !team.madePlayoffs,
  };
}

/** `neutral` is team A's exported opponent entry for team B; `home` is the team hosting, if any. */
export function matchupCardData(
  teamA: IndexTeam,
  teamB: IndexTeam,
  neutral: OpponentResult,
  home: HomeSide = null,
  effect: HomeCourtEffect | null = null,
): MatchupCardData {
  const result = applyHomeCourt(neutral, home, effect);
  const seriesP = bestOfSeven(neutral, home, effect);
  const winner = result.p >= 0.5 ? "a" : "b";
  const winProbability = winner === "a" ? result.p : 1 - result.p;
  return {
    teamA: cardTeam(teamA),
    teamB: cardTeam(teamB),
    winner,
    winProbability,
    seriesProbability: winner === "a" ? seriesP : 1 - seriesP,
    marginText: formatMargin(Math.abs(result.m)),
    venueText: !home || !effect ? "on a neutral court" : home === winner ? "at home" : "on the road",
  };
}

export function tournamentCardData(
  title: string,
  bracket: BracketResult,
  odds: TitleOddsResult,
  label: (key: string) => string,
  fanLine?: string,
): TournamentCardData {
  const { definition } = bracket;
  const final = bracket.rounds[bracket.rounds.length - 1][0];
  const runnerUp = final.winner === final.top ? final.bottom : final.top;
  const winnerWins = final.winner === final.top ? final.topWins : final.bottomWins;
  const loserWins = final.winner === final.top ? final.bottomWins : final.topWins;
  const topOdds = [...odds.entrants]
    .sort((a, b) => b.titleProbability - a.titleProbability || a.seed - b.seed)
    .slice(0, 4)
    .map((e) => ({ label: label(e.key), probability: e.titleProbability }));
  return {
    title,
    subtitle: `${definition.entrants.length} teams · best-of-${definition.seriesBestOf} · neutral court`,
    champion: label(bracket.champion),
    championSeed: definition.entrants.indexOf(bracket.champion) + 1,
    finalLine:
      definition.seriesBestOf === 1
        ? `Beat ${label(runnerUp)} in the final`
        : `Beat ${label(runnerUp)} ${winnerWins}-${loserWins} in the final`,
    topOdds,
    runs: odds.runs,
    fanLine,
  };
}
