import { Link, NavLink, Outlet } from "react-router-dom";
import { DUEL_API } from "../lib/duelApi";
import { ASK_COURT } from "../lib/askFlag";
import { DAILY_THREE } from "../lib/dailyFlag";

export default function Layout() {
  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="site-header__inner">
          <Link to="/" className="brand">
            <img className="brand__mark" src="/favicon.svg" alt="" width="30" height="30" />
            <span className="brand__name">Court of All Time</span>
          </Link>
          <nav className="site-nav" aria-label="Primary">
            <NavLink to="/matchup">Any two teams</NavLink>
            {DAILY_THREE && <NavLink to="/daily">Daily Three</NavLink>}
            <NavLink to="/tournament">Tournament</NavLink>
            {DUEL_API && <NavLink to="/duel">Duel</NavLink>}
            {ASK_COURT && <NavLink to="/ask">Ask</NavLink>}
            <NavLink to="/about">About</NavLink>
          </nav>
        </div>
      </header>

      <main className="site-main">
        <Outlet />
      </main>

      <footer className="site-footer">
        <p>
          Court of All Time is an unofficial fan project. Not affiliated with the NBA or any team.
          Results are model projections for fun, not betting advice.
        </p>
      </footer>
    </div>
  );
}
