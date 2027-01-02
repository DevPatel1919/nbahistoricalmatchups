# Contributing

Guide for anyone (human or agent) changing this repo. Read it before touching features, training, or model artifacts.

For product, tournament, growth, creator, or monetization work, start with
`docs/product/HANDOFF.md`. It records the settled product decisions and routes
each independently implementable feature to its own agent brief.

## What this software is

An NBA game-outcome predictor built on public box-score data: the historical simulator covers 1985–86 onward, the pre-game model and duel mode 1997–98 onward. It contains two models with different jobs:

| Model | Question it answers | Inputs | Code | Artifacts |
|---|---|---|---|---|
| **Historical matchup simulator** | "Who wins: 2017 Warriors vs 1998 Bulls?" | Completed full-season team profiles | `src/models/train_model_experiments.py`, `src/models/predict_matchup.py` | `models/experiments/` (training), `models/releases/` (served) |
| **Pre-game model** | "Who wins tonight's game?" Intended for betting. | Only what is known before tip-off: season-to-date stats, Elo, recent form, rest, lineup strength | `src/models/train_pregame_model.py` | `models/pregame/` |

The long-term goal is a betting app that makes money. That means the pre-game model is judged against sportsbook prices, not on raw accuracy. Sportsbook closing lines pick the winner roughly 68–70% of the time. A model beyond that range is almost certainly **leaking**, meaning it is seeing information from after tip-off.

A public website in front of the simulator, **Court of All Time**, is specced in [`docs/frontend-handoff.md`](docs/frontend-handoff.md): precomputed matchups served as static files, with no API.

## The point-in-time rule

This is the one rule that must never break. Every training feature for a game is computed **only from games that tipped off before it**. That means none of the game's own result, and nothing later in the season.

This repo has already been burned once. An earlier model claimed 71% playoff accuracy because its playoff features were aggregated over each team's full playoff run, including the game being predicted. The honest number was about 61%.

When you add or change a feature:

- Build it with cumulative or rolling aggregates that are `shift()`-ed, or with `merge_asof(..., allow_exact_matches=False)`. Follow the existing code: `cumulative_profiles` / `attach_pregame_profile` in `backend/scripts/build_matchup_training_data.py`, and `prior_rolling_mean` in `backend/scripts/build_pregame_features.py`.
- Order games by the timestamp in `TeamStatisticsExtended.csv`. `games.csv` disagrees with it for about 40 games, and mixing the two can put a game's own row before it.
- Season-level normalisations (z-scores, percentiles) use the **previous** season's distribution. The historical simulator's z-scores come from one definition, `league_reference` / `add_relative_columns` in `build_team_season_profiles_extended.py`: training rows against the previous season, served (completed) seasons against their own. `test_pregame_leakage.py` recomputes every `_z` training value from the previous season's raw rows.
- `team_season_profiles_extended.csv` holds full-season aggregates. It is a valid **input** for the historical simulator and is **never** valid as a training feature.
- Extend `src/models/test_pregame_leakage.py` to cover the new feature, then run it. It must exit 0. It works by recomputing features from raw files and comparing them with the built data. It correctly fails on the old leaky data, so a pass means something.

Lineup features use the players who actually appeared in each game. Live predictions must replace that with the expected active roster from the injury report and inactive list. Keep that assumption visible anywhere those features are used.

## Pipeline

Run from the repo root, in this order:

```
python backend/scripts/import_dataset.py                  # Kaggle download into data/raw/ (needs KAGGLE_USERNAME / KAGGLE_KEY in .env)
python backend/scripts/import_bbref_dataset.py            # F12 Daily Three only: Basketball-Reference totals into data/raw/bbref/ (rights caveat: HANDOFF commercial-data gate)
python backend/scripts/clean_team_histories.py
python backend/scripts/build_team_season_profiles_extended.py
python backend/scripts/build_pregame_features.py          # ~2 min (player box scores)
python backend/scripts/build_matchup_training_data.py      # duel + pre-game training data (1998 on)
python backend/scripts/build_historical_training_data.py   # historical simulator training data (1987 on, z-scores)
python scripts/backtest_older_seasons.py                  # F11: 1986-97 evidence; writes older_seasons_matchups.csv
python src/models/test_pregame_leakage.py                 # must pass before training
python src/models/train_pregame_model.py                  # ~15 s
python src/models/train_model_experiments.py --data data/processed/historical_training_data.csv --out models/experiments/hist_v2   # historical simulator, 10+ min
python scripts/evaluate_hist_v2.py                        # hist-v2 against hist-v1: reports/hist_v2_evaluation.md
```

Training never changes what is served. To ship a historical-simulator run, build it into a release, activate it, then re-export and verify the static site data:

```
python scripts/promote_release.py --build hist-vN --from models/experiments/hist_v2 --info models/experiments/hist_v2/release_info.json
python scripts/promote_release.py --activate hist-vN      # --activate <previous> rolls back
python scripts/export_static_site_data.py
python scripts/verify_static_export.py                     # must pass before deploy
python scripts/build_mystery_schedule.py                   # F14: Mystery Opponent's clues follow the export; answers don't change
python -m pytest tests/test_release_integrity.py           # release checks + matchup smoke suite
```

- Raw inputs live in `data/raw/` and outputs in `data/processed/`. Both are gitignored, so running these scripts is the only way to get the data.
- Each script's module docstring states what it reads and writes.

### Ask the Court (F13)

The question-answering feature reads the active release and the exported site data. After either changes, rebuild its
corpus, re-run its tests, and upload it before the Worker serves the new release:

```
python scripts/build_rag_corpus.py                  # data/rag/: corpus, model inputs, facts (committed)
python scripts/build_rag_tool_fixtures.py           # the tool fixtures the Worker's port must match
python scripts/build_rag_worker_fixtures.py         # the parity fixtures (questions, real answers)
python -m pytest tests/test_rag_*.py
python scripts/eval_rag.py --config answer-gemma4 --split dev     # model calls go to Workers AI, cached and capped
python scripts/build_ask_stats.py --env staging     # the stats search's player and team tables (never committed); needs data/raw/
python scripts/upload_rag_index.py --env staging    # Vectorize, D1 (ASK_DB), KV; production only with the owner's OK
```

Model calls need `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (a Workers AI token) in `.env`. They are cached in
`data/processed/rag/` and stop at `RAG_DEV_NEURON_CAP` a UTC day, so evaluation stays inside the free allowance. Choose on
dev and score test once per reported configuration, as below. The plan and every session's record are in
`docs/product/features/F13-ask-the-court.md`.

## Evaluating a change

- **Split:** chronological, with train ≤ 2018, validation 2019–2021 and test ≥ 2022. Choose hyperparameters and feature sets on validation only, then score test once.
- **Trusted number:** the walk-forward table (`models/pregame/walk_forward.csv`). Each season is scored by a model fit on all earlier seasons.
- **Rank models by log loss and calibration first, accuracy second.** Betting stakes depend on probabilities being right, not just the pick. Check `test_calibration` in `pregame_metrics.json` whenever you change the model.
- **Report metrics honestly.** Record what the model actually scored, and state it when a target is not met. The training scripts write the note "Did not reach 80% validation accuracy; saved the best honest model."
- Profit claims need historical odds data, which the repo does not have yet. Until it does, describe results as accuracy and log loss, not as ROI.

## Code conventions

Match the surrounding code:

- **Scripts:** a module docstring that ends with a `Run from repo root:` block. Uppercase path and config constants at the top, built from `REPO_ROOT = Path(__file__).resolve().parents[N]`, and a `main()` function behind `if __name__ == "__main__":`.
- **Section banners:** `# ---...` comment banners between sections, and aligned `=` in blocks of related assignments.
- **Output:** print progress with string concatenation (`print("Rows: " + str(n))`). End each script by printing what it saved and where.
- **Validation:** check inputs and outputs explicitly (empty frames, duplicate keys, nulls in required columns) and `raise ValueError` with a descriptive message.
- **Models:** sklearn `Pipeline` of `SimpleImputer(median)` → `StandardScaler` → estimator. Pickle the whole pipeline and save its column list as JSON next to it.
- **Constants:** shared stat definitions live in one place. `MEAN_STATS` / `PCT_STATS` in `build_team_season_profiles_extended.py` are imported by the matchup builder, so add a stat there once.
- **Artifacts:** training scripts write to their own folder (`models/experiments/` or `models/pregame/`). The simulator is served only from an immutable release bundle in `models/releases/<version>/`, whose `manifest.json` pins every file by sha256. `models/production/` holds nothing but the `ACTIVE_RELEASE` pointer. Never copy loose artifacts there, and never edit a built release; build a new version instead.

## Known gotchas

- **Seasons before 1996-97 have no `TeamStatisticsExtended.csv` rows.** `load_team_games` in `build_team_season_profiles_extended.py` reads them from `TeamStatistics.csv` and computes the advanced stats with `BOX_SCORE_FORMULAS`. The NBA's rebound percentages cannot be reproduced that way, so they are blank for those seasons (`UNMATCHED_FORMULA_COLS`), as are the situational-scoring stats. `TeamStatistics.csv` stores 0, not blank, for `plusMinusPoints` and situational points before 1996-97. Evidence: `reports/older_seasons_backtest.md`.
- **Blank game types (2000–01 and 2021–22):** most 2021–22 rows and about half of 2000–01's in the raw team-game files have no `gameType`. The historical simulator fills them from `Games.csv` (`load_team_games(..., fill_game_types=True)`, F11), so its profiles and training data have both full seasons. `matchup_training_data.csv` (duel mode, pre-game model) deliberately does not: it still has 4 games from 2022 and half of 2001, so walk-forward skips 2022 and its test split effectively covers 2023–2026. Changing that would change the duel pool's puzzle ids.
- **Season labels:** every script treats a game in October or later as the next season, which labels the 5 October 2020 bubble Finals games as 2021. The historical simulator gives playoff games the calendar year they were played in (`assign_season_playoffs_by_year`); the duel and pre-game scripts keep the old rule.
- **Mixed date formats:** `gameDateTimeEst` omits the leading zero on some hours. Parse it with `pd.to_datetime(..., format="mixed")`.
- **Releases are all-or-nothing:** `src/models/release.py` loads the active release as one unit and raises a single `ReleaseError` before inference if any file is missing, any hash differs, the column count or estimator feature names disagree with `columns.json`, or `models/production/` contains anything besides `ACTIVE_RELEASE`. There is no file-by-file fallback. Before Sep 2026 there was, and a retrain paired 196-feature weights with a stale 70-column list. Release files are marked `-text` in `.gitattributes` so line-ending conversion cannot change their hashes.
- **No public accuracy figure:** `hist-v1`'s recorded 71.04% came from leaky training features and must never be quoted. The served `hist-v2` has honest point-in-time numbers in its `metrics.json` (`pointInTime`; 64.6% on 2022–26 test games), but the owner chose on 2026-10-01 not to publish one, so `publicAccuracyClaim` stays null. Do not quote a number without the owner's OK.
- **Served features are computed in memory:** `predict_matchup` and the static export add the `_z` columns to the profile CSV when they load it (`add_own_season_relative_columns`), so the CSV's columns never change. `_pctile` features are still not servable. `_diff` columns are read from the two profiles, so a model may list `_diff` columns without their `home_`/`away_` parts.
- **Long jobs on Windows:** a long training run started with the shell's background option can die silently when the session moves on. Launch it with PowerShell `Start-Process` and redirect output to a log file.
