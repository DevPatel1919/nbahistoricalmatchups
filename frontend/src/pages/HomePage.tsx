import { Link } from "react-router-dom";
import ArenaBackdrop from "../components/ArenaBackdrop";
import MysteryOpponent from "../components/mystery/MysteryOpponent";
import { DUEL_API } from "../lib/duelApi";
import { DAILY_THREE } from "../lib/dailyFlag";

/** Mystery Opponent (F14), with the other ways to play under it. */
export default function HomePage() {
  return (
    <>
      <section className="arena">
        <ArenaBackdrop />
        <div className="arena__inner">
          <MysteryOpponent />
        </div>
      </section>

      <section className="mode mode--feature" aria-labelledby="matchup-cta-heading">
        <div>
          <h2 id="matchup-cta-heading">Any two teams. One court.</h2>
          <p>Settle any argument: pick two teams from any season since 1986 and watch them play.</p>
        </div>
        <Link className="btn btn--big" to="/matchup">
          Pick two teams
        </Link>
      </section>

      <div className="modes">
        {DAILY_THREE && (
          <section className="mode" aria-labelledby="daily-cta-heading">
            <h2 id="daily-cta-heading">Daily Three</h2>
            <p>Three games a day, same for everyone. Pick the winners, then watch them play out.</p>
            <Link className="btn" to="/daily">
              Play today's three
            </Link>
          </section>
        )}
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
    </>
  );
}
