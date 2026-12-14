// What the old cabs say. UI only: the simulation never reads this, so it can stay random.
export const CUT_LINES = [
  'HONK.',
  'Cash only, robot.',
  'Who drew on my street?',
  'Forty years. Never turned left.',
  'Get a job, toaster.',
  'My GPS is a paper map.',
  'You call that a car?',
  'Meter is running, pal.',
];

export const TOWED_LINES = ['Towed.', 'Flat. Again.', 'Calling a human.'];

export const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];
