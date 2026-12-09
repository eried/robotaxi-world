# Review log

Each round: build the top item, run every test, then a fresh reviewer (a subagent with no prior context) plays or inspects the build as a sceptical first-time player and as an art director. Scores are 1–5. Stop when every score is 4+ for two rounds in a row, or after 12 rounds.

## Backlog (highest first)

1. **You never see what you buy.** In orbit the fleet is invisible, so 24 cabs look like 3. → Make the owned fleet visible as gold traffic around each city, scaled to fleet size, and give each purchase a visible arrival.
2. **Purchases are not decisions.** Skills all cost a flat 300, buttons show bare numbers, and the jump to city 5 is a wall. → Show "+X mi/s" on buy buttons, mark the best value, make skill costs grow, and smooth the city cost curve.
3. **Phone layout buries the game.** The panel covers about 60% of the screen and toasts stack over the HUD. → Compact one-line rows in a 40% sheet, one toast at a time, a HUD scrim.
4. **Street view looks like a debug grid.** → Extruded buildings, per-trait terrain and props, ride pins.
5. Smaller issues: the title tagline sits on the cloud highlight; HUD text washes out over clouds; the desktop panel covers the mute button; the first codex entry has no reveal moment; buy buttons have no clear affordable state or "mi" unit; the e2e title screenshot captures the loader.
6. Balance: starts from Tokyo cover the world in about 4.1–4.5 h, against about 3.0–3.5 h from other starts, because the bots finish fewer continent and corridor bonuses. The economy test (Austin and Oslo) passes.

---

## Round 1 — smallest playable loop

**Built:** globe with day/night line, clouds, atmosphere and city lights; 40 cities, 4 vehicles (Cybercab- and Robovan-style models of our own), 6 traits, 8 skills, corridors, continents, codex and a version restart; panels and charts; synthesised audio; three quality tiers; street view; balance fitted to target pacing.

**Tests**

| Check | Result |
|---|---|
| Unit tests (rules) | 39/39 pass |
| Economy sim, 3 bots × 2 starts, 4 h | pass. Austin: city 2 at 20–29 s, city 5 at 121–139 s, world in 3.0–3.4 h, longest idle 27 s |
| Playwright, 1920x1200 | pass. Average 60 fps, 5th percentile 60, minimum 31; first load 2.9 MB; ready in 2.5 s; 0 console errors; 4 cities in 3 min |
| Playwright, 390x844 | pass. Average 60 fps, minimum 53; first load 3.2 MB; ready in 2.1 s; 0 console errors; 4 cities in 3 min |
| Licence check | 6/6 assets credited |

**Scores** (fresh reviewer)

| Area | Score | Evidence |
|---|---|---|
| First-minute clarity | 3 | The picker question, onboarding toasts and the "Next city in 10s · 34 mi" chip are clear. The first cab is a glowing dot, and price buttons are bare numbers. |
| Feel | 2 | 62 purchases in 3 minutes, all by tapping numbers in a list. Feedback is a faint "+26" float, and no vehicle appears in orbit view. |
| Depth | 3 | The systems exist, but every skill costs 300, and the jump from city 4 to city 5 (26.7K miles, about 3 minutes) feels like a wall. |
| Visual quality | 2 | The globe is good. Street view is a flat grid. The Robovan thumbnail reads as a gold bar and Optimus as a white cut-out. |
| Performance | 4 | About 60 fps, a 3 MB first load, no errors. One dip to 31 fps on the car profile. |
| Tone | 3 | Codex copy has character, and the palette is consistent. System messages are flat, and "Undiscovered" repeats 12 times. |

**Weakest screen:** street view. A commercial game would extrude a varied skyline per trait, put the real fleet on lanes with headlights, show ride pins and miles pop-ups, and frame it with a tilted camera.

**Three biggest problems**
1. You never see what you buy.
2. Purchases are not decisions.
3. The phone layout buries the game.

**Fix this round:** see Round 2.
