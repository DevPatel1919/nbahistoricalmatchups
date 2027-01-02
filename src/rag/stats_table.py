"""
stats_table.py

The tables behind Ask the Court's stats search (F13 Session 9): every player's
season and every team's season since 1985-86, as rows the Worker can filter and
sort (worker/src/ask/stats.ts). scripts/build_ask_stats.py calls these.

Player rows are added up from the Kaggle box scores (PlayerStatistics.csv).
Nothing here reads data/raw/bbref/ (F13 owner decisions, "Data").

A player who changed teams mid-season has one row per team and one row for the
whole season (team_key ''), which is the one league-wide questions use. A player
with one team has a single row, marked is_total.
"""

import re
import unicodedata
from pathlib import Path

import numpy as np
import pandas as pd

from backend.scripts.build_team_season_profiles_extended import (
    GAME_TYPE_PLAYOFF,
    GAME_TYPE_REGULAR,
    assign_season_playoffs_by_year,
    game_id_prefix,
)

REGULAR  = "regular"
PLAYOFFS = "playoffs"
# NBA game ids: 2 regular season (NBA Cup games that count in the standings included), 4 playoffs.
# The play-in (5) and the NBA Cup final (6) count towards neither, as in the NBA's own totals.
STAGE_BY_PREFIX = {"2": REGULAR, "4": PLAYOFFS}
GAME_TYPE_OF    = {REGULAR: GAME_TYPE_REGULAR, PLAYOFFS: GAME_TYPE_PLAYOFF}

FIRST_SEASON_IN_DATA = 1986

# Raw box-score column -> table column, summed per player-season.
BOX_COLS = {
    "points":                 "points",
    "reboundsTotal":          "rebounds",
    "reboundsOffensive":      "offensive_rebounds",
    "reboundsDefensive":      "defensive_rebounds",
    "assists":                "assists",
    "steals":                 "steals",
    "blocks":                 "blocks",
    "turnovers":              "turnovers",
    "foulsPersonal":          "fouls",
    "fieldGoalsMade":         "fg_made",
    "fieldGoalsAttempted":    "fg_attempted",
    "threePointersMade":      "threes_made",
    "threePointersAttempted": "threes_attempted",
    "freeThrowsMade":         "ft_made",
    "freeThrowsAttempted":    "ft_attempted",
}
# Counted or maximised per game before adding up.
GAME_COUNTS = ["double_doubles", "triple_doubles", "games_40_points", "games_50_points"]
GAME_HIGHS  = {"high_points": "points", "high_rebounds": "rebounds", "high_assists": "assists"}
SUM_COLS    = ["games", "minutes"] + list(BOX_COLS.values()) + GAME_COUNTS

PLAYER_COLUMNS = ["player_id", "season", "stage", "team_key", "team", "is_total", "season_games"] + SUM_COLS + list(GAME_HIGHS)

# Team table column -> profile column.
TEAM_STATS = {
    "win_pct":               "regular_win_pct",
    "net_rating":            "regular_net_rating",
    "offensive_rating":      "regular_offensive_rating",
    "defensive_rating":      "regular_defensive_rating",
    "pace":                  "regular_pace",
    "true_shooting":         "regular_true_shooting_percentage",
    "effective_fg":          "regular_effective_field_goal_percentage",
    "fg_pct":                "regular_fg_pct",
    "three_pct":             "regular_three_pt_pct",
    "ft_pct":                "regular_ft_pct",
    "opponent_effective_fg": "regular_opponent_effective_field_goal_percentage",
    "turnover_pct":          "regular_team_turnover_percentage",
    "forced_turnover_pct":   "regular_opponent_turnover_percentage",
    "assist_pct":            "regular_assist_percentage",
    "points":                "regular_points_per_game",
    "points_allowed":        "regular_opponent_points_per_game",
    "point_diff":            "regular_point_diff_per_game",
    "rebounds":              "regular_rebounds_per_game",
    "offensive_rebounds":    "regular_offensive_rebounds_per_game",
    "assists":               "regular_assists_per_game",
    "steals":                "regular_steals_per_game",
    "blocks":                "regular_blocks_per_game",
    "turnovers":             "regular_turnovers_per_game",
}

# Other names people type, both sides normalized. Spellings first, then nicknames.
ALIASES = {
    "fat lever": "lafayette lever", "steve smith": "steven smith", "nene": "nene hilario", "isaac austin": "ike austin",
    "danny schayes": "dan schayes", "ronald murray": "flip murray", "clarence weatherspoon": "clar weatherspoon",
    "world b free": "world free", "yi jianlian": "jianlian yi", "cliff robinson": "cliff t robinson",
    "magic": "magic johnson", "earvin johnson": "magic johnson", "mj": "michael jordan", "shaq": "shaquille oneal",
    "kobe": "kobe bryant", "lebron": "lebron james", "steph curry": "stephen curry", "steph": "stephen curry",
    "kd": "kevin durant", "kg": "kevin garnett", "cp3": "chris paul", "dirk": "dirk nowitzki", "giannis": "giannis antetokounmpo",
    "wemby": "victor wembanyama", "luka": "luka doncic", "sga": "shai gilgeous alexander", "hakeem": "hakeem olajuwon",
    "akeem olajuwon": "hakeem olajuwon", "kareem": "kareem abdul jabbar", "melo": "carmelo anthony", "dwade": "dwyane wade",
    "d wade": "dwyane wade", "t mac": "tracy mcgrady", "tmac": "tracy mcgrady", "dame": "damian lillard",
    "ron artest": "metta world peace", "metta world peace": "ron artest", "penny hardaway": "anfernee hardaway",
    "muggsy": "muggsy bogues", "tyrone bogues": "muggsy bogues", "dr j": "julius erving", "the admiral": "david robinson",
    "greek freak": "giannis antetokounmpo", "jokic": "nikola jokic", "manu": "manu ginobili", "jimmer": "jimmer fredette",
}

_LETTERS  = str.maketrans({"ı": "i", "ð": "d", "Ð": "D", "đ": "d", "Đ": "D", "ø": "o", "Ø": "O", "ł": "l", "Ł": "L",
                           "æ": "ae", "Æ": "AE", "ß": "ss"})
_SUFFIXES = {"jr", "sr", "ii", "iii", "iv"}


def normalize_name(name) -> str:
    """"Luka Dončić" -> "luka doncic", "Shaquille O'Neal" -> "shaquille oneal". stats.ts normalizes questions the same way."""
    text = unicodedata.normalize("NFKD", str(name).translate(_LETTERS))
    text = text.encode("ascii", "ignore").decode("ascii").lower().replace("-", " ")
    words = re.sub(r"[^a-z0-9 ]", "", text).split()
    while len(words) > 2 and words[-1] in _SUFFIXES:
        words.pop()
    return " ".join(words)


def parse_minutes(values: pd.Series) -> pd.Series:
    """numMinutes is a float, except about 2,000 rows written as "MM:SS"."""
    out = pd.to_numeric(values, errors="coerce")
    clock = values.astype(str).str.extract(r"^(\d+):(\d{1,2})$").astype(float)
    return out.fillna(clock[0] + clock[1] / 60).fillna(0.0)


# ---------------------------------------------------------------------------
# Players
# ---------------------------------------------------------------------------

def load_player_games(index: pd.DataFrame, path: Path) -> pd.DataFrame:
    """One row per player per regular-season or playoff game they played in, with the team-season key."""
    cols = ["firstName", "lastName", "personId", "gameId", "gameDateTimeEst", "playerteamId", "playerteamName",
            "numMinutes"] + list(BOX_COLS)
    df = pd.read_csv(path, usecols=cols, low_memory=False, encoding="utf-8")
    print("Player rows read: " + str(len(df)))
    # The game id says the stage: gameType is blank or "NBA Emirates Cup" on some games that count.
    df["stage"] = game_id_prefix(df["gameId"]).map(STAGE_BY_PREFIX)
    df = df[df["stage"].notna()].copy()
    df["season"] = assign_season_playoffs_by_year(df["gameDateTimeEst"], df["stage"].map(GAME_TYPE_OF))
    df = df[df["season"].isin(set(index["season"]))]

    # Some rows have no team id (half of 2000-01, the 2022 playoffs); their name matches index.json's for that season.
    keys    = index.set_index(["franchiseId", "season"])["key"]
    by_name = index.set_index(["name", "season"])["key"]
    df["playerteamId"] = pd.to_numeric(df["playerteamId"], errors="coerce").astype("Int64")
    df["team_key"] = pd.Series(pd.MultiIndex.from_arrays([df["playerteamId"], df["season"]]).map(keys), index=df.index, dtype=object)
    no_id = df["playerteamId"].isna()
    df.loc[no_id, "team_key"] = pd.MultiIndex.from_arrays([df.loc[no_id, "playerteamName"], df.loc[no_id, "season"]]).map(by_name)

    for raw in BOX_COLS:
        df[raw] = pd.to_numeric(df[raw], errors="coerce").fillna(0).astype(int)
    df = df.rename(columns=BOX_COLS)
    df["minutes"] = parse_minutes(df["numMinutes"])
    # No minutes means did not play. A row with stats but no minutes did, so it counts.
    df = df[(df["minutes"] > 0) | (df[list(BOX_COLS.values())].sum(axis=1) > 0)]

    unmatched = df[df["team_key"].isna()]
    if len(unmatched):
        raise ValueError(str(len(unmatched)) + " player-games match no team-season, e.g. "
                         + str(unmatched[["season", "playerteamName", "lastName"]].head().values.tolist()))
    if df.duplicated(subset=["gameId", "personId"]).any():
        raise ValueError("A player appears twice in one game in PlayerStatistics.csv.")

    tens = (df[["points", "rebounds", "assists", "steals", "blocks"]] >= 10).sum(axis=1)
    df["games"]           = 1
    df["double_doubles"]  = (tens >= 2).astype(int)
    df["triple_doubles"]  = (tens >= 3).astype(int)
    df["games_40_points"] = (df["points"] >= 40).astype(int)
    df["games_50_points"] = (df["points"] >= 50).astype(int)
    for high, col in GAME_HIGHS.items():
        df[high] = df[col]
    print("Player-games that count: " + str(len(df)))
    return df


def merge_duplicate_ids(games: pd.DataFrame, people: pd.DataFrame) -> pd.DataFrame:
    """
    A few players have some games under a second id that Players.csv knows only
    by name (Loy Vaught's first six seasons). Those move to the id with a
    biography, when exactly one has the same name.
    """
    bio   = people["birthDate"].notna() | people["fromYear"].notna()
    norm  = (people["firstName"].fillna("") + " " + people["lastName"].fillna("")).map(normalize_name)
    known = people[bio].groupby(norm[bio])["personId"].agg(list)
    used  = set(games["player_id"])
    moves = {}
    for pid, name in zip(people.loc[~bio, "personId"], norm[~bio]):
        real = known.get(name, [])
        if pid in used and len(real) == 1 and real[0] in used:
            moves[pid] = real[0]
    print("Duplicate player ids merged: " + str(len(moves)))
    return games.assign(player_id=games["player_id"].replace(moves))


def build_player_seasons(games: pd.DataFrame, index: pd.DataFrame) -> pd.DataFrame:
    """PLAYER_COLUMNS, one row per player-season-stage-team plus a whole-season row for players with more than one team."""
    how   = {c: "sum" for c in SUM_COLS} | {c: "max" for c in GAME_HIGHS}
    teams = index.set_index("key")
    title = teams["city"] + " " + teams["name"]
    team_games = teams["wins"] + teams["losses"]

    by_team = games.groupby(["player_id", "season", "stage", "team_key"], as_index=False).agg(how)
    count   = by_team.groupby(["player_id", "season", "stage"])["team_key"].transform("count")
    by_team["is_total"] = (count == 1).astype(int)
    by_team["team"]     = by_team["team_key"].map(title)
    # The games a player's own team played, which the NBA's minimums scale with (2019-20: 63 to 75).
    by_team["season_games"] = by_team["team_key"].map(team_games)

    moved  = by_team[count > 1]
    totals = moved.groupby(["player_id", "season", "stage"], as_index=False).agg(
        how | {"season_games": "max", "team": lambda names: " and ".join([", ".join(names.iloc[:-1]), names.iloc[-1]])})
    totals["team_key"], totals["is_total"] = "", 1

    out = pd.concat([by_team, totals], ignore_index=True)
    out["minutes"]      = out["minutes"].round(1)
    out = out.sort_values(["season", "stage", "player_id", "is_total", "team_key"], ignore_index=True)[PLAYER_COLUMNS]
    if out.isna().any().any():
        raise ValueError("Player seasons have blanks: " + str(out.columns[out.isna().any()].tolist()))
    return out


def build_players(games: pd.DataFrame, people: pd.DataFrame) -> pd.DataFrame:
    """One row per player: the name to show, the spellings that find them, positions, and their points since 1985-86."""
    latest = games.sort_values("gameDateTimeEst").groupby("player_id").tail(1).set_index("player_id")
    out = pd.DataFrame({"name": (latest["firstName"].fillna("").str.strip() + " " + latest["lastName"].fillna("").str.strip()).str.strip()})
    out["norm"]   = out["name"].map(normalize_name)
    out["career_points"] = games.groupby("player_id")["points"].sum()
    seasons = games.groupby("player_id")["season"]
    out["first_season"], out["last_season"] = seasons.min(), seasons.max()
    by_norm = {}
    for other, real in ALIASES.items():
        by_norm.setdefault(real, []).append(other)
    out["aliases"] = ["|".join(by_norm.get(n, [])) for n in out["norm"]]

    people = people.drop_duplicates("personId").set_index("personId")
    flags  = people[["guard", "forward", "center"]].apply(pd.to_numeric, errors="coerce").fillna(0) > 0
    letters = flags["guard"].map({True: "G", False: ""}) + flags["forward"].map({True: "F", False: ""}) + flags["center"].map({True: "C", False: ""})
    out["positions"] = letters.reindex(out.index).fillna("")
    # fromYear is the year a player's first season started. Their totals here miss the seasons before the data.
    first = pd.to_numeric(people["fromYear"], errors="coerce").reindex(out.index)
    out["started_earlier"] = (first < FIRST_SEASON_IN_DATA - 1).astype(int)
    out = out.reset_index().sort_values("player_id", ignore_index=True)
    return out[["player_id", "name", "norm", "aliases", "positions", "career_points", "first_season", "last_season", "started_earlier"]]


# ---------------------------------------------------------------------------
# Teams
# ---------------------------------------------------------------------------

def identify(profiles: pd.DataFrame, index: pd.DataFrame) -> pd.DataFrame:
    """The profiles with index.json's key and era-correct city and name."""
    names = index[["franchiseId", "season", "key", "city", "name"]]
    out = profiles.merge(names, left_on=["team_id", "season"], right_on=["franchiseId", "season"], how="left", validate="one_to_one")
    if out["key"].isna().any() or len(out) != len(index):
        raise ValueError("The team profiles and index.json list different team-seasons.")
    return out


def build_team_seasons(profiles: pd.DataFrame, champions: dict) -> pd.DataFrame:
    """One row per team-season: the profile's stats, and each one's z-score against its own league where it has one."""
    champion_keys = set(champions.values())
    out = pd.DataFrame({
        "team_key":      profiles["key"],
        "season":        profiles["season"].astype(int),
        "franchise_id":  profiles["team_id"].astype(int),
        "team":          profiles["city"] + " " + profiles["name"],
        "nickname":      profiles["name"],
        "wins":          profiles["regular_wins"].astype(int),
        "losses":        profiles["regular_losses"].astype(int),
        "champion":      profiles["key"].isin(champion_keys).astype(int),
        "made_playoffs": profiles["made_playoffs"].astype(int),
        "playoff_wins":  profiles["playoff_wins"].fillna(0).astype(int),
        "playoff_losses": profiles["playoff_losses"].fillna(0).astype(int),
    })
    for name, col in TEAM_STATS.items():
        out[name] = profiles[col].round(4)
        mean, std = (profiles.groupby("season")[col].transform(f) for f in ("mean", "std"))
        z = profiles[col + "_z"] if col + "_z" in profiles else (profiles[col] - mean) / std
        out[name + "_z"] = z.round(4)
    out = out.sort_values("team_key", ignore_index=True)
    if out.isna().any().any():
        raise ValueError("Team seasons have blanks: " + str(out.columns[out.isna().any()].tolist()))
    return out


# ---------------------------------------------------------------------------
# SQL
# ---------------------------------------------------------------------------

TABLES = ["ask_players", "ask_player_seasons", "ask_team_seasons"]
# D1 refuses a statement over 100 KB.
MAX_STATEMENT = 90_000


def sql_value(value) -> str:
    if isinstance(value, str):
        return "'" + value.replace("'", "''") + "'"
    if isinstance(value, (float, np.floating)):
        return format(float(value), ".4f").rstrip("0").rstrip(".") or "0"
    return str(int(value))


def insert_statements(table: str, frame: pd.DataFrame) -> list[str]:
    head = "INSERT INTO " + table + " (" + ", ".join(frame.columns) + ") VALUES\n"
    out, rows, size = [], [], len(head)
    for record in frame.itertuples(index=False):
        row = "(" + ",".join(sql_value(v) for v in record) + ")"
        length = len(row.encode("utf-8")) + 2
        if rows and size + length > MAX_STATEMENT:
            out.append(head + ",\n".join(rows) + ";")
            rows, size = [], len(head)
        rows.append(row)
        size += length
    out.append(head + ",\n".join(rows) + ";")
    return out


def stats_sql(players: pd.DataFrame, player_seasons: pd.DataFrame, team_seasons: pd.DataFrame) -> str:
    """Replaces every row. The schema is worker/migrations-ask/0003_ask_stats.sql."""
    lines = ["DELETE FROM " + t + ";" for t in TABLES]
    for table, frame in zip(TABLES, [players, player_seasons, team_seasons]):
        lines += insert_statements(table, frame)
    return "\n".join(lines) + "\n"
