"""The tables behind Ask the Court's stats search (F13 Session 9), on small made-up games."""

import sqlite3
import sys
from pathlib import Path

import pandas as pd
import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT))

from src.rag import stats_table as st

INDEX = pd.DataFrame([
    {"key": "2001-suns",  "season": 2001, "franchiseId": 10, "city": "Phoenix", "name": "Suns",  "wins": 51, "losses": 31},
    {"key": "2001-bulls", "season": 2001, "franchiseId": 20, "city": "Chicago", "name": "Bulls", "wins": 15, "losses": 67},
])
PEOPLE = pd.DataFrame([
    {"personId": 1, "firstName": "Ace", "lastName": "Guard", "birthDate": "1970-01-01", "fromYear": 1983, "guard": 1, "forward": 1, "center": 0},
    {"personId": 2, "firstName": "Ace", "lastName": "Guard", "birthDate": None, "fromYear": None, "guard": 0, "forward": 0, "center": 0},
    {"personId": 3, "firstName": "Shaquille", "lastName": "O'Neal", "birthDate": "1972-03-06", "fromYear": 1992, "guard": 0, "forward": 0, "center": 1},
])


def game(pid, game_id, team_id, points, day="2001-01-10", minutes="30", name=None, **stats):
    person = PEOPLE.set_index("personId").loc[pid]
    return {"firstName": person["firstName"], "lastName": person["lastName"], "personId": pid, "gameId": game_id,
            "gameDateTimeEst": day + " 19:00:00", "playerteamId": team_id, "playerteamName": name or "Suns", "numMinutes": minutes,
            **{c: 0 for c in st.BOX_COLS}, "points": points, **stats}


GAMES = [
    game(1, 20000001, 10, 41, reboundsTotal=10, assists=11),
    game(1, 20000002, 20, 9, day="2001-02-10", minutes="12:30"),           # traded; "MM:SS" minutes
    game(2, 20000003, None, 20, day="2001-03-10", name="Bulls"),            # the same man's second id, and no team id
    game(3, 20000001, 10, 55, reboundsTotal=12),
    game(3, 20000002, 10, 0, minutes="0"),                                   # did not play
    game(3, 40000001, 10, 30, day="2001-05-01"),                             # playoffs
    game(3, 50000001, 10, 99, day="2001-04-20"),                             # play-in: counts towards neither
]


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    path = tmp_path_factory.mktemp("stats") / "PlayerStatistics.csv"
    pd.DataFrame(GAMES).to_csv(path, index=False)
    games = st.load_player_games(INDEX, path).rename(columns={"personId": "player_id"})
    games = st.merge_duplicate_ids(games, PEOPLE)
    return st.build_players(games, PEOPLE), st.build_player_seasons(games, INDEX)


def test_a_traded_player_has_team_rows_and_one_whole_season(built):
    rows = built[1][built[1]["player_id"] == 1].set_index("team_key")
    assert set(rows.index) == {"2001-suns", "2001-bulls", ""}
    assert rows.loc["", ["points", "games", "is_total"]].tolist() == [70, 3, 1]
    assert rows.loc["2001-bulls", ["points", "games", "is_total"]].tolist() == [29, 2, 0]
    assert rows.loc["", "team"] == "Chicago Bulls and Phoenix Suns"
    assert rows.loc["2001-bulls", "minutes"] == 42.5


def test_counts_games_played_by_stage(built):
    shaq = built[1][built[1]["player_id"] == 3].set_index("stage")
    assert shaq.loc["regular", ["games", "points", "double_doubles", "games_50_points", "high_points"]].tolist() == [1, 55, 1, 1, 55]
    assert shaq.loc["playoffs", ["games", "points"]].tolist() == [1, 30]
    ace = built[1][(built[1]["player_id"] == 1) & (built[1]["team_key"] == "")].iloc[0]
    assert ace[["triple_doubles", "games_40_points", "high_assists", "season_games"]].tolist() == [1, 1, 11, 82]


def test_players_carry_names_nicknames_and_partial_careers(built):
    players = built[0].set_index("player_id")
    assert list(players.index) == [1, 3]
    assert players.loc[3, ["norm", "aliases", "positions", "started_earlier"]].tolist() == ["shaquille oneal", "shaq", "C", 0]
    assert players.loc[1, ["positions", "started_earlier", "career_points"]].tolist() == ["GF", 1, 70]


def test_names_normalize_as_the_worker_does():
    assert st.normalize_name("Luka Dončić") == "luka doncic"
    assert st.normalize_name("Gary Payton II") == "gary payton"
    assert st.normalize_name("Shai Gilgeous-Alexander") == "shai gilgeous alexander"


def test_sql_loads_into_the_worker_schema_and_replaces(built):
    db = sqlite3.connect(":memory:")
    for name in sorted((REPO_ROOT / "worker" / "migrations-ask").glob("*.sql")):
        db.executescript(name.read_text(encoding="utf-8"))
    columns = [r[1] for r in db.execute("PRAGMA table_info(ask_team_seasons)")]
    teams = pd.DataFrame([{c: ("x'y" if c in ("team_key", "team", "nickname") else 1) for c in columns}])
    sql = st.stats_sql(built[0], built[1], teams)
    for _ in range(2):
        db.executescript(sql)
    assert db.execute("SELECT COUNT(*) FROM ask_player_seasons").fetchone()[0] == len(built[1])
    assert db.execute("SELECT team FROM ask_team_seasons").fetchone()[0] == "x'y"
    assert max(len(s.encode()) for s in sql.split(";\n")) <= 100_000


def test_an_unknown_team_stops_the_build(tmp_path):
    path = tmp_path / "PlayerStatistics.csv"
    pd.DataFrame([game(1, 20000001, 999, 10)]).to_csv(path, index=False)
    with pytest.raises(ValueError, match="match no team-season"):
        st.load_player_games(INDEX, path)
