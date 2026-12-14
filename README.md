# Cybercab Turf

Territory capture with robotaxis, drawn in pencil. Tap a Cybercab and the city goes into slow motion. Tap the street to drop flags. Drive out, loop back to the gold, and the block is mine, riders included. Old taxis that touch the trail cut it.

Five cities, four levels each, one taxi rule per city:

| City | Rival | Rule |
|---|---|---|
| New York | Yellow cab | Never turns left. Right every third crossing, or when blocked. |
| Bangkok | Tuk-tuk | Zigzags: right, then left at the next crossing. Never takes riders. |
| London | Black cab | Turns towards the nearest Cybercab outside my land. |
| Mexico City | Beetle | Straight until blocked, then straight back. |
| Tokyo | Sedan | Loops a timetable, bows at corners, a clean lap claims the block. |

Fan-made concept. Not affiliated with Tesla.

## Run

```
npm install
npm run dev        # http://localhost:5287
npm test           # rules, plus balance bots on every level
npm run e2e        # plays New York 1 with real taps, car and phone screens
npm run bands      # balance table: idle, reckless, human, smart bots
npm run build      # static build in dist/, ready to zip for itch.io
```

All balance numbers are in `src/balance.json`. The rules in `src/sim/` are deterministic and never touch the browser.

Controls: touch or mouse. Keyboard: arrows move a cursor, Enter taps, Tab picks the next cab, Space goes, Backspace undoes a flag, Esc pauses. Gamepad: stick, A, B undo, X go, RB next cab, Start.
