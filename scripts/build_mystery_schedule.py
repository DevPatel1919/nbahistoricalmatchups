"""
build_mystery_schedule.py

Builds the Mystery Opponent puzzles (docs/product/features/F14-mystery-opponent.md):
one day file per puzzle number plus meta.json, under frontend/public/data/mystery/.

  answer    one of the 288 Daily Three pool teams. None repeats until all have
            been used, then none within REPEAT_GAP days. A franchise never comes
            up twice within FRANCHISE_GAP days. The first OPENING_DAYS are
            marquee teams.
  hints     seven, one per miss, each a different type. The first four are
            shuffled from FIRST, the last three from the team colours plus two
            of LATE.
  bands     one character per team in index.json order: how strong the hidden
            team is against that guess, 0 (much stronger) to 4 (much weaker),
            and "=" at the answer itself.

Days already written keep their answer and hint order, so a rebuild never
changes a released puzzle; only the values are refreshed. Re-run this whenever
index.json or the team files change, because bands follow index.json's order.
To add days: python scripts/build_mystery_schedule.py --days 730
"""

import argparse
import json
import random
import statistics
from datetime import date, timedelta
from pathlib import Path

from mystery_kits import kit

DATA = Path(__file__).resolve().parents[1] / "frontend" / "public" / "data"
OUT = DATA / "mystery"
LAUNCH = "2027-01-01"
DAYS = 365
OPENING_DAYS = 14
REPEAT_GAP = 180
FRANCHISE_GAP = 7
FIRST = ["conference", "decade", "title", "focus"]
LATE = ["wins", "scoring", "initials", "location"]
# A win probability for the guess, neutral court, at or below each cut.
BAND_CUTS = (0.35, 0.45, 0.55, 0.65)

EAST = {
    1610612737, 1610612738, 1610612739, 1610612741, 1610612748, 1610612749, 1610612751, 1610612752,
    1610612753, 1610612754, 1610612755, 1610612761, 1610612764, 1610612765, 1610612766,
}
# Seasons (by ending year) a franchise spent in the other conference.
CONFERENCE_EXCEPTIONS = {
    (1610612766, 1990): "West",  # Charlotte
    (1610612748, 1989): "West",  # Miami
    (1610612753, 1991): "West",  # Orlando
    (1610612740, 2003): "East",  # New Orleans
    (1610612740, 2004): "East",
}


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def conference(team):
    key = (team["franchiseId"], team["season"])
    return CONFERENCE_EXCEPTIONS.get(key, "East" if team["franchiseId"] in EAST else "West")


def focus(team, league):
    """Which end of the floor stood further above that season's league."""

    def z(stat):
        values = [t[stat] for t in league]
        return (team[stat] - statistics.mean(values)) / statistics.pstdev(values)

    # A lower defensive rating is better, so the sum is offence minus defence.
    lean = z("offRating") + z("defRating")
    return "Offense first" if lean > 0.5 else "Defense first" if lean < -0.5 else "Balanced"


def band(p):
    a, b, c, d = BAND_CUTS
    return "0" if p < a else "1" if p < b else "2" if p <= c else "3" if p <= d else "4"


def hint(kind, team, entry, champion, league):
    star = max(entry["starters"], key=lambda s: s["ppg"])
    if kind == "conference":
        return "Conference", conference(team)
    if kind == "decade":
        return "Decade", f"{team['season'] // 10 * 10}s"
    if kind == "title":
        return "Title", "Won the championship" if champion else "Did not win it all"
    if kind == "focus":
        return "Focus", focus(team, league)
    if kind == "wins":
        low = entry["wins"] // 5 * 5
        return "Wins", f"{low} to {low + 4}"
    if kind == "scoring":
        low = int(star["ppg"] // 3) * 3
        return "Top starter", f"{low} to {low + 2}.9 points a game"
    if kind == "initials":
        return "Top starter", "Initials " + "".join(f"{w[0]}." for w in star["name"].split()[:2])
    if kind == "location":
        return "Location", f"Starts with {team['city'][0]}"
    if kind == "colors":
        text = ", ".join(name for name, _ in kit(team["name"], team["season"])["c"])
        return "Team colors", text[0].upper() + text[1:]
    raise ValueError(kind)


def hint_order(rng):
    first = FIRST[:]
    rng.shuffle(first)
    late = ["colors", *rng.sample(LATE, 2)]
    rng.shuffle(late)
    return first + late


def pick_answer(rng, n, history, teams, pool):
    recent = {teams[k]["franchiseId"] for k in history[-(FRANCHISE_GAP - 1):]}
    used = set(history) if len(history) < len(pool) else set(history[-REPEAT_GAP:])
    open_keys = [k for k in pool if k not in used]
    choices = [k for k in open_keys if teams[k]["franchiseId"] not in recent] or open_keys
    if n <= OPENING_DAYS:
        choices = [k for k in choices if pool[k]["tier"] == "marquee"] or choices
    return rng.choice(choices)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--days", type=int, default=DAYS)
    args = parser.parse_args()

    index = read(DATA / "index.json")["teams"]
    teams = {t["key"]: t for t in index}
    daily = read(DATA / "daily" / "teams.json")
    pool, champions = daily["teams"], set(daily["champions"].values())
    leagues = {}
    for t in index:
        leagues.setdefault(t["season"], []).append(t)

    days_dir = OUT / "days"
    days_dir.mkdir(parents=True, exist_ok=True)
    last = max(args.days, *(int(p.stem) for p in days_dir.glob("*.json")), 0)
    history = []
    for n in range(1, last + 1):
        path = days_dir / f"{n}.json"
        rng = random.Random(f"mystery-opponent:1:{n}")
        if path.exists():
            old = read(path)
            key, kinds = old["answer"]["key"], [h["kind"] for h in old["hints"]]
        else:
            key, kinds = pick_answer(rng, n, history, teams, pool), hint_order(rng)
        history.append(key)
        team, entry = teams[key], pool[key]
        opponents = read(DATA / "teams" / f"{key}.json")["opponents"]
        hints = []
        for kind in kinds:
            label, text = hint(kind, team, entry, key in champions, leagues[team["season"]])
            hints.append({"kind": kind, "label": label, "text": text})
        write(path, {
            "n": n,
            "date": (date.fromisoformat(LAUNCH) + timedelta(days=n - 1)).isoformat(),
            "answer": {
                "key": key,
                "champion": key in champions,
                "five": [s["short"] for s in entry["starters"]],
                "kit": kit(team["name"], team["season"]),
            },
            "hints": hints,
            # The team file holds the answer's own odds; a guess sees the other side.
            "bands": "".join("=" if t["key"] == key else band(round(1 - opponents[t["key"]]["p"], 6)) for t in index),
        })
    write(OUT / "meta.json", {"launchDate": LAUNCH, "lastDay": last})
    print(f"{last} puzzles, {len(set(history))} different teams")


if __name__ == "__main__":
    main()
