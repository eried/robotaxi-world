# Turf: route drawing replaces the tower defense

## Why

The tower defense played itself: cabs picked riders up on their own and the player mostly watched. The user asked for a full overhaul:
- routes drawn with a finger or mouse
- battery as fuel
- funny rivals (old-school taxis and parodies of the ride apps) that take their turn and cannot cross your lines
- the goal of conquering zones through rider satisfaction, with good balance

## The loop

1. **Plan.** You see the waiting riders, their pins and each rival's dashed plan. You draw one route per car, and battery limits the length.
2. **Drive.** Your cars drive at the same time. A car picks a rider up by passing them and drops them off on their pin. Ending a route on a lit charger refills the car.
3. **Rivals.** Your route cells and your cars are walls. Each rival has its own rule, and its comedy comes from that rule:
   - Checker & Sons follows a memorised route and honks when blocked.
   - Lyfd reroutes and picks its target on vibes.
   - Yoober chases the best fare and cancels every third round.
4. **End of round.**
   - Patience ticks down. A rider who walks costs you 1, and the leading rival in that zone gains 2.
   - Zones flip at 9 satisfaction with a lead of 2.
   - Your first zone unlocks the Robovan, which seats groups.
   - Riders spawn and rivals arrive on schedule.

**Win:** 4 of 6 zones. **Lose:** a rival holds 3 zones, or round 18 ends.

## Decisions (mine, the user said "you decide")

- **Turn-based, not real time.** Lines can only be walls if the rivals move after you, and turns keep drawing calm on a phone and in a car.
- **Simultaneous drive.** All your cars move at once, so blocking with one car while another delivers is a real choice.
- **Telegraphed rival plans.** Without them, blocking is luck. With them it is the core skill: the blocker bot wins faster than the greedy one, and a test checks it.
- **Walked riders feed the leading rival.** This gives rivals a way to conquer when you neglect a zone, so doing nothing loses to a rival, not just to the clock.
- **Parody names:** Checker & Sons, Lyfd, Yoober. No logos, no real marks.

## Balance contract (`tests/unit/turf-bands.test.ts`)

- Idle loses on every seed, mostly to a rival taking 3 zones.
- Random loses on every seed.
- Greedy wins 7 to 10 of 10 seeds, with an average win round between 8 and 15.
- Blocker wins faster than greedy.
