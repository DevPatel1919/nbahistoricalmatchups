import { useEffect, useState } from "react";
import { track, type MatchupEntry } from "../lib/analytics";
import { Link, useNavigate } from "react-router-dom";
import type { IndexTeam } from "../types";
import { loadIndex } from "../lib/dataLoader";
import { buildMatchupSlug, canonicalOrder } from "../lib/slug";
import ArenaBackdrop from "../components/ArenaBackdrop";
import SearchPicker from "../components/SearchPicker";
import BrowseGrid from "../components/BrowseGrid";
import { DUEL_API } from "../lib/duelApi";
import { DAILY_THREE } from "../lib/dailyFlag";

/** The first pair is on the court when the page loads. */
const SUGGESTIONS: [string, string][] = [
  ["1996-bulls", "2017-warriors"],
  ["1986-celtics", "2008-celtics"],
  ["1998-bulls", "2017-warriors"],
  ["2001-lakers", "2008-celtics"],
  ["1998-jazz", "2016-cavaliers"],
  ["2015-warriors", "2023-nuggets"],
];

/** The earliest season in the export, as its ending year (1986 = 1985-86). */
function firstSeason(teams: IndexTeam[]): number {
  return teams.reduce((min, t) => Math.min(min, t.season), Infinity);
}

function randomPair(teams: IndexTeam[]): [IndexTeam, IndexTeam] {
  const a = teams[Math.floor(Math.random() * teams.length)];
  let b = a;
  while (b.key === a.key) b = teams[Math.floor(Math.random() * teams.length)];
  return [a, b];
}

function slugFor(a: IndexTeam, b: IndexTeam): string {
  const [first, second] = canonicalOrder(a.key, a.season, b.key, b.season);
  return buildMatchupSlug(first, second);
}

export default function HomePage() {
  const [teams, setTeams] = useState<IndexTeam[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The visitor's own first pick. Their second goes straight to the result.
  const [first, setFirst] = useState<IndexTeam | null>(null);
  // The pair Shuffle dealt, in place of the one the page opens with.
  const [dealt, setDealt] = useState<[IndexTeam, IndexTeam] | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    loadIndex()
      .then((data) => setTeams(data.teams))
      .catch((e) => setError(String(e)));
  }, []);

  const byKey = (key: string) => teams?.find((t) => t.key === key);

  const goToMatchup = (a: IndexTeam, b: IndexTeam, from: MatchupEntry) => {
    navigate(`/${slugFor(a, b)}`, { state: { entry: from } });
  };

  // The surface the second team came from is the matchup's entry surface.
  const handlePick = (team: IndexTeam, source: MatchupEntry) => {
    if (!first) setFirst(team);
    else if (team.key !== first.key) goToMatchup(first, team, source);
  };

  if (error) {
    return <p className="center-note">Couldn't load team data: {error}</p>;
  }

  if (!teams) {
    return (
      <p className="center-note">
        <span className="loading-dot" aria-hidden="true" /> Loading team-seasons&hellip;
      </p>
    );
  }

  const shuffle = () => {
    if (teams.length < 2) return;
    const pair = randomPair(teams);
    track({ name: "random_matchup_rolled", matchup: slugFor(...pair) });
    setFirst(null);
    setDealt(pair);
  };

  const [a, b] = first ? [first, null] : (dealt ?? SUGGESTIONS[0].map((key) => byKey(key) ?? null));

  return (
    <>
      <section className="arena">
        <ArenaBackdrop />
        <div className="arena__inner">
          <h1>Any two teams. One court.</h1>

          <div className="matchup-board">
            <div className="matchup-board__teams" aria-live="polite">
              <BoardTeam team={a} side="a" />
              <BoardTeam team={b} side="b" />
            </div>
            <div className="matchup-board__actions">
              <button
                type="button"
                className="btn btn--primary btn--big"
                disabled={!a || !b}
                onClick={() => a && b && goToMatchup(a, b, dealt ? "random" : "suggested")}
              >
                Who wins?
              </button>
              {first ? (
                <button type="button" className="btn btn--big" onClick={() => setFirst(null)}>
                  Clear
                </button>
              ) : (
                <button type="button" className="btn btn--big" onClick={shuffle}>
                  Shuffle
                </button>
              )}
            </div>
            <div className="matchup-board__search">
              <p>{first ? "Now find their opponent" : "Or pick your own two teams"}</p>
              <SearchPicker
                teams={teams}
                onSelect={(t) => handlePick(t, "home-search")}
                excludeKey={first?.key}
                placeholder='Try "98 bulls" or "2017 warriors"'
              />
            </div>
          </div>
        </div>
      </section>

      {DAILY_THREE && (
        <section className="mode mode--feature" aria-labelledby="daily-cta-heading">
          <div>
            <h2 id="daily-cta-heading">Daily Three</h2>
            <p>Three games a day, same for everyone. Pick the winners, then watch them play out.</p>
          </div>
          <Link className="btn btn--big" to="/daily">
            Play today's three
          </Link>
        </section>
      )}

      <div className="modes">
        <section className="mode" aria-labelledby="tournament-cta-heading">
          <h2 id="tournament-cta-heading">Champions Bracket</h2>
          <p>Sixteen title teams since 1998. Fill your bracket, then see how the model plays it out.</p>
          <Link className="btn" to="/tournament">
            Make your picks
          </Link>
        </section>
        <section className="mode" aria-labelledby="builder-cta-heading">
          <h2 id="builder-cta-heading">Build your own</h2>
          <p>Choose the teams from any seasons and run your own tournament.</p>
          <Link className="btn" to="/tournament/new">
            Start a bracket
          </Link>
        </section>
        {DUEL_API && (
          <section className="mode" aria-labelledby="duel-cta-heading">
            <h2 id="duel-cta-heading">Duel mode</h2>
            <p>Five real games with the scores hidden. Call the winners and take on the pre-game model.</p>
            <Link className="btn" to="/duel">
              Play a set
            </Link>
          </section>
        )}
      </div>

      <section className="browse">
        <h2>Classic arguments</h2>
        <div className="browse-grid browse-grid--wide">
          {SUGGESTIONS.slice(1).map(([keyA, keyB]) => {
            const teamA = byKey(keyA);
            const teamB = byKey(keyB);
            if (!teamA || !teamB) return null;
            return (
              <button key={keyA + keyB} type="button" onClick={() => goToMatchup(teamA, teamB, "suggested")}>
                <span className="franchise-name">
                  {teamA.season} {teamA.name}
                </span>
                <span className="franchise-count">
                  vs {teamB.season} {teamB.name}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div>
        <BrowseGrid teams={teams} onSelect={(t) => handlePick(t, "browse")} />
        {/* The board is far above the browse grid, so the first pick is repeated here. */}
        {first && (
          <div className="pick-bar">
            <span>
              <strong>
                {first.season} {first.name}
              </strong>{" "}
              picked. Now choose an opponent.
            </span>
            <button type="button" className="btn btn--small" onClick={() => setFirst(null)} aria-label="Clear the first team">
              Clear
            </button>
          </div>
        )}
      </div>
      <p className="home-count">
        {teams.length.toLocaleString("en-US")} team-seasons since {firstSeason(teams)}.
      </p>
    </>
  );
}

function BoardTeam({ team, side }: { team: IndexTeam | null; side: "a" | "b" }) {
  if (!team) {
    return <div className="board-team board-team--empty">Pick an opponent</div>;
  }
  return (
    <div className={`board-team board-team--${side}`}>
      <span className="board-team__season">
        {team.season} {team.city}
      </span>
      <span className="board-team__name">{team.name}</span>
      <span className="board-team__facts tabular">
        {team.wins}–{team.losses}
      </span>
    </div>
  );
}
