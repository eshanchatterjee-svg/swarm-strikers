# Game tester

A robot that plays the game and says what goes wrong. It uses the same keys, stick and buttons as a person and sees the match a moment late.

```
cd tester
npm install
npx playwright install chromium
node tutorial.cjs   # every tutorial lesson
node matches.cjs    # full matches: all levels, stadiums and nations, the cup, same laptop
node menus.cjs      # every menu on six screen sizes, settings, a controller, online play
```

## Tutorial

It plays as a careful player, a slow beginner, someone who lets go of the stick to press a button, and someone pressing at random. A lesson is a PROBLEM if it gets stuck, if a player gives up, or if fewer than 60% of tries work. Random presses only count when they get a lesson stuck.

| Option | What it does |
|---|---|
| `--course solo` | Only one course: `solo`, `def` or `off` |
| `--lesson flick` | Only one lesson. Give its course too |
| `--rounds 4` | How many times each kind of player plays |
| `--persona careful,beginner` | Which players: `careful`, `beginner`, `letsgo`, `masher` |
| `--input touch` | `touch` or `keys` |
| `--nation 0,3` | Which nations to play as |
| `--tries 5` | How many failed tries before a player gives up |
| `--shots out` | Save a picture of every lesson |
| `--game old.html` | Test another copy of the game |

In Claude Code, ask for the `game-tester` agent to run it and look at the pictures too.

## Matches

Watches every moment of each match for things that should never happen: a ball nobody can reach, a player who never gets up, a score that jumps, a celebration that never ends, a result that isn't saved. `--only solo`, `duo` or `cup` plays one kind, and `--rounds 3` plays more.

## Menus

Checks that every button can be reached and that settings are kept after a reload. The controller is a pretend one. Online matches run between browser tabs on one computer, not over the real internet service. `--only screens`, `settings`, `pad` or `online` runs one part. `--shots out` saves pictures.

## What it can't tell you

It doesn't test sound, real phones, real controllers or a real internet connection, and it can't say whether the game is fun or confusing.
