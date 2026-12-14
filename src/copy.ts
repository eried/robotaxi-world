// Everything the game says. UI only: the simulation never reads this, so picks here can be random.
import type { Kind, LoseWhy } from './sim/sim';

export const NAMES: Record<Kind, string> = {
  yellow: 'Yellow cab', black: 'Black cab', tuktuk: 'Tuk-tuk', beetle: 'Beetle', sedan: 'Sedan', tram: 'Tram',
};

export const RULES: Record<Kind, string> = {
  yellow: 'Never turns left. Right every third crossing.',
  black: 'Hunts my cabs outside my land.',
  tuktuk: 'Zigzags. Grabs riders on crossings.',
  beetle: 'Straight until blocked, then straight back.',
  sedan: 'Laps its block. A clean lap claims it.',
  tram: 'Runs its rails. Picks up anyone on them.',
};

const CUT: Record<Kind, string[]> = {
  yellow: ['HONK.', 'Cash only, robot.', 'Forty years. Never turned left.', 'Who drew on my street?', 'Get a job, toaster.'],
  black: ['Four years learning these streets.', 'Mind your line, guv.', 'Not on my patch.', 'I know a shortcut.'],
  tuktuk: ['Beep beep!', 'Tour? Very cheap!', 'Sorry, full of tourists!', 'Weeee!'],
  beetle: ['No reverse gear!', 'Straight ahead, always.', 'No brakes, no regrets.', 'Beep. Beep. Bonk.'],
  sedan: ['Sumimasen.', 'Exactly on time.', 'Please excuse me.', 'The schedule is the schedule.'],
  tram: ['Ding ding.', 'Rails do not swerve.', 'Next stop: you.', 'I was here in 1894.'],
};
const STOLEN: Record<Kind, string[]> = {
  yellow: ['Cash only.', 'Get in.', 'Meter is running.'],
  black: ['Where to, love?', 'Hop in.'],
  tuktuk: ['Full!'],
  beetle: ['Hop in, amigo.', 'Vámonos.'],
  sedan: ['Welcome aboard.', 'Doors open automatically.'],
  tram: ['Tap your card.', 'Mind the gap.'],
};
const POLITE = ['After you.', 'I will wait.', 'Sumimasen...', 'No hurry.'];
const WALKED = ['Forget it.', 'Too slow!', 'I will take a yellow one.', 'Walking is faster.'];
const TOWED = ['Wrecked.', 'Totalled.', 'Calling a human.'];

export const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];
export const cutLine = (k: Kind) => pick(CUT[k]);
export const stolenLine = (k: Kind) => pick(STOLEN[k]);
export const politeLine = () => pick(POLITE);
export const walkedLine = () => pick(WALKED);
export const towedLine = () => pick(TOWED);

export const RESULT = {
  won: ['Block party.', 'Mine now.', 'Turf taken.', 'Not bad for a toaster.'],
  lost: {
    race: 'The old cabs got there first.',
    towed: 'No Cybercabs left.',
    time: 'Out of time. The meter kept running.',
    land: 'They took every block I had.',
  } satisfies Record<LoseWhy, string>,
};

export const CALL_WORDS = [['taxi', 'TAXI!'], ['hey', 'HEY!'], ['taxi', 'TAXI!'], ['overhere', 'OVER HERE!'], ['taxi', 'TAXI!'], ['oi', 'OI!']] as const;
