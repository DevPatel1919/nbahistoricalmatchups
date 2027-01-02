"""
build_ask_stats.py

Builds the tables behind Ask the Court's stats search (F13 Session 9) and,
with --env, loads them into that Worker environment's ASK_DB through Wrangler.

Reads
  data/raw/PlayerStatistics.csv                      player box scores (gitignored)
  data/raw/Players.csv                               positions, first season
  data/raw/Games.csv                                 champions
  data/processed/team_season_profiles_extended.csv   team stats
  frontend/public/data/index.json                    team-season keys

Writes
  data/processed/rag/upload/ask_stats.sql            every row (gitignored: the repo is public, and
                                                     a full player database is not ours to publish)

Before the first upload, apply the migrations (worker/migrations-ask/0003_ask_stats.sql).
Uploading replaces every row and leaves the rest of ASK_DB alone.

Run from repo root:
    python scripts/build_ask_stats.py                    # about a minute; writes the file only
    python scripts/build_ask_stats.py --env staging      # and uploads it
"""

import argparse
import sys
from pathlib import Path

import pandas as pd

_REPO_ROOT_FOR_IMPORTS = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT_FOR_IMPORTS) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT_FOR_IMPORTS))

from backend.scripts.build_team_season_profiles_extended import add_own_season_relative_columns
from scripts.export_daily_data import GAMES_PATH, PEOPLE_PATH, PLAYERS_PATH, derive_champions, load_index
from scripts.upload_rag_index import ENVIRONMENTS, OUTPUT_DIR, wrangler
from src.models.model_config import PROFILES_PATH
from src.rag import stats_table as st

SQL_PATH = OUTPUT_DIR / "ask_stats.sql"


def build() -> tuple:
    index     = load_index()
    profiles  = st.identify(add_own_season_relative_columns(pd.read_csv(PROFILES_PATH)), index)
    champions = derive_champions(pd.read_csv(GAMES_PATH, usecols=["gameId", "gameDateTimeEst", "gameType", "winner"], low_memory=False), index)
    games = st.load_player_games(index, PLAYERS_PATH).rename(columns={"personId": "player_id"})
    people = pd.read_csv(PEOPLE_PATH, encoding="utf-8")
    games = st.merge_duplicate_ids(games, people)
    return st.build_players(games, people), st.build_player_seasons(games, index), st.build_team_seasons(profiles, champions)


def main():
    parser = argparse.ArgumentParser(description="Build Ask the Court's stats tables, and optionally upload them.")
    parser.add_argument("--env", choices=sorted(ENVIRONMENTS), help="upload to this Worker environment")
    args = parser.parse_args()

    players, player_seasons, team_seasons = build()
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    SQL_PATH.write_text(st.stats_sql(players, player_seasons, team_seasons), encoding="utf-8", newline="\n")
    print("Players: " + str(len(players)) + "  Player-season rows: " + str(len(player_seasons)) + "  Team-seasons: " + str(len(team_seasons)))
    print("Saved " + str(SQL_PATH) + " (" + str(round(SQL_PATH.stat().st_size / 1e6, 1)) + " MB)")
    if args.env:
        wrangler(["d1", "execute", "ASK_DB", "--remote", "--yes", "--file", str(SQL_PATH), *ENVIRONMENTS[args.env]["wrangler_env"]])
        print("Uploaded the stats tables to " + args.env + ".")


if __name__ == "__main__":
    main()
