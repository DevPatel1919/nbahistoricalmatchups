# F14: Mystery Opponent

A daily game on the home page: find the hidden NBA team-season in eight guesses.
Each guess "plays" the hidden team through the released model. Owner request and
design decisions, 2027-01-01.

## Rules

- One hidden team a day, the same for everyone, changing at the player's local
  midnight. Puzzle #1 is 2027-01-01.
- Answers come from the 288-team Daily Three pool. Any of the exported
  team-seasons can be guessed.
- Every guess says whether the hidden team is stronger or weaker (five bands cut
  at 35, 45, 55 and 65% on a neutral court), earlier or later (yellow within
  three seasons), and whether the franchise is right.
- Every miss unlocks a hint, each a different type. Hints 1–4 are conference,
  decade, title and offense/defense focus, shuffled. Hints 5–7 are the team
  colors plus two of win range, top starter's scoring, top starter's initials
  and first letter of the location, shuffled. The order changes daily and is the
  same for everyone.
- Eight guesses, then the answer. Simulated players who use half the clues solve
  about 98% within eight.
- A mystery jersey takes on the team's colors with the color hint and becomes the
  era's jersey at the end.
- The streak counts finished days, won or lost, and forgives one missed day.

## Files

| What | Where |
|---|---|
| Puzzle builder | `scripts/build_mystery_schedule.py` |
| Jersey designs (data) | `scripts/mystery_kits.py` |
| Day files | `frontend/public/data/mystery/` |
| Rules, save, share text | `frontend/src/mystery/game.ts` |
| Jersey renderer | `frontend/src/mystery/jersey.ts` |
| UI | `frontend/src/components/mystery/` |
| Tests | `frontend/tests/unit/mystery.test.ts`, `frontend/tests/e2e/mystery.spec.ts` |

The save is `ct:mystery:v1` in the browser. Nothing is sent to a server apart from
the two analytics events `mystery_started` and `mystery_completed`, when a
provider is configured.

## Keeping it running

- **Re-run the builder after any re-export.** A day's `bands` follow the order of
  `index.json`. If they disagree, the page refuses the puzzle and the unit tests
  fail. Written days keep their answer and hint order.
- **The last puzzle is 2027-12-31.** Before then, run
  `python scripts/build_mystery_schedule.py --days 730` and merge. Teams start
  repeating at puzzle #289 (2027-10-16), never within 180 days.

## Known limits

- The day file holds the answer, so a technical player can read it, and a private
  window replays the day. Fine for a casual game; a leaderboard would need the
  Worker to check guesses.
- Eleven jersey designs (`ref=False` in `mystery_kits.py`) were drawn from memory
  and need a check: 76ers from 2018, Hawks 2008–2015 and from 2021, Kings from
  2003, Nuggets from 2019, Rockets from 2020, Warriors, and Wizards.
- Not built: a collection wall and a friends leaderboard.
