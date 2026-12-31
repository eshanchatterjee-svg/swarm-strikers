# Game tester

A robot that plays every tutorial lesson and says which ones fail or get stuck. It uses the same keys, stick and buttons as a person and sees the match a moment late.

```
cd tester
npm install
npx playwright install chromium
node tutorial.cjs
```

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

It doesn't test controllers, sound, full matches or real phones, and a person can still find a lesson confusing that the robot passes.
