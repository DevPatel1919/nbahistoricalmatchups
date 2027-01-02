-- Ask the Court's stats search (F13 Session 9): rows a question can filter and sort,
-- in place of lists made ahead of time. worker/src/ask/stats.ts builds every query from a
-- fixed list of columns; scripts/build_ask_stats.py fills the tables and can replace them
-- at any time. An empty table only means questions are answered as before.

CREATE TABLE ask_players (
  player_id       INTEGER PRIMARY KEY,
  name            TEXT NOT NULL,
  norm            TEXT NOT NULL,     -- lower case, no accents or punctuation
  aliases         TEXT NOT NULL,     -- other spellings and nicknames, "|" between them
  positions       TEXT NOT NULL,     -- letters from G, F and C
  career_points   INTEGER NOT NULL,  -- since 1985-86; picks between players who share a surname
  first_season    INTEGER NOT NULL,
  last_season     INTEGER NOT NULL,
  started_earlier INTEGER NOT NULL   -- 1: played before the data starts, so career totals are partial
);

-- One row per player, season, stage and team. is_total marks the row that stands for the
-- whole season: a traded player has one more row for it, with team_key ''.
CREATE TABLE ask_player_seasons (
  player_id    INTEGER NOT NULL,
  season       INTEGER NOT NULL,     -- the year it ended
  stage        TEXT NOT NULL,        -- 'regular' or 'playoffs'
  team_key     TEXT NOT NULL,
  team         TEXT NOT NULL,
  is_total     INTEGER NOT NULL,
  season_games INTEGER NOT NULL,     -- regular-season games the team played, for minimums
  minutes      REAL NOT NULL,
  games              INTEGER NOT NULL,
  points             INTEGER NOT NULL,
  rebounds           INTEGER NOT NULL,
  offensive_rebounds INTEGER NOT NULL,
  defensive_rebounds INTEGER NOT NULL,
  assists            INTEGER NOT NULL,
  steals             INTEGER NOT NULL,
  blocks             INTEGER NOT NULL,
  turnovers          INTEGER NOT NULL,
  fouls              INTEGER NOT NULL,
  fg_made            INTEGER NOT NULL,
  fg_attempted       INTEGER NOT NULL,
  threes_made        INTEGER NOT NULL,
  threes_attempted   INTEGER NOT NULL,
  ft_made            INTEGER NOT NULL,
  ft_attempted       INTEGER NOT NULL,
  double_doubles     INTEGER NOT NULL,
  triple_doubles     INTEGER NOT NULL,
  games_40_points    INTEGER NOT NULL,
  games_50_points    INTEGER NOT NULL,
  high_points        INTEGER NOT NULL,
  high_rebounds      INTEGER NOT NULL,
  high_assists       INTEGER NOT NULL,
  PRIMARY KEY (player_id, season, stage, team_key)
) WITHOUT ROWID;
CREATE INDEX ask_player_seasons_season ON ask_player_seasons (stage, season);
CREATE INDEX ask_player_seasons_team ON ask_player_seasons (team_key);

-- Each stat is the season's average or rate; its _z is how far it was from that season's
-- league average, in standard deviations.
CREATE TABLE ask_team_seasons (
  team_key       TEXT PRIMARY KEY,
  season         INTEGER NOT NULL,
  franchise_id   INTEGER NOT NULL,
  team           TEXT NOT NULL,
  nickname       TEXT NOT NULL,
  wins           INTEGER NOT NULL,
  losses         INTEGER NOT NULL,
  champion       INTEGER NOT NULL,
  made_playoffs  INTEGER NOT NULL,
  playoff_wins   INTEGER NOT NULL,
  playoff_losses INTEGER NOT NULL,
  win_pct               REAL NOT NULL, win_pct_z REAL NOT NULL,
  net_rating            REAL NOT NULL, net_rating_z REAL NOT NULL,
  offensive_rating      REAL NOT NULL, offensive_rating_z REAL NOT NULL,
  defensive_rating      REAL NOT NULL, defensive_rating_z REAL NOT NULL,
  pace                  REAL NOT NULL, pace_z REAL NOT NULL,
  true_shooting         REAL NOT NULL, true_shooting_z REAL NOT NULL,
  effective_fg          REAL NOT NULL, effective_fg_z REAL NOT NULL,
  fg_pct                REAL NOT NULL, fg_pct_z REAL NOT NULL,
  three_pct             REAL NOT NULL, three_pct_z REAL NOT NULL,
  ft_pct                REAL NOT NULL, ft_pct_z REAL NOT NULL,
  opponent_effective_fg REAL NOT NULL, opponent_effective_fg_z REAL NOT NULL,
  turnover_pct          REAL NOT NULL, turnover_pct_z REAL NOT NULL,
  forced_turnover_pct   REAL NOT NULL, forced_turnover_pct_z REAL NOT NULL,
  assist_pct            REAL NOT NULL, assist_pct_z REAL NOT NULL,
  points                REAL NOT NULL, points_z REAL NOT NULL,
  points_allowed        REAL NOT NULL, points_allowed_z REAL NOT NULL,
  point_diff            REAL NOT NULL, point_diff_z REAL NOT NULL,
  rebounds              REAL NOT NULL, rebounds_z REAL NOT NULL,
  offensive_rebounds    REAL NOT NULL, offensive_rebounds_z REAL NOT NULL,
  assists               REAL NOT NULL, assists_z REAL NOT NULL,
  steals                REAL NOT NULL, steals_z REAL NOT NULL,
  blocks                REAL NOT NULL, blocks_z REAL NOT NULL,
  turnovers             REAL NOT NULL, turnovers_z REAL NOT NULL
);

-- What the stats search looked for, next to the question. NULL when it wasn't used.
ALTER TABLE ask_log ADD COLUMN searched TEXT;
