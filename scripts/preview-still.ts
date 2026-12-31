/** The one moment the preview hub can stand at, for a run that compares what its pages show with what they showed before. */
import type { Clock } from '../packages/film/src/clock.ts';
import { CLOCK } from '../packages/hub/src/db/test-clock.ts';

/** A Wednesday morning at work, in the weeks the preview's own dated facts are from. */
const MOMENT = Date.parse('2026-12-16T16:20:30Z');
/** How many times slower than the true clock the hub's runs while it is seeded, so that a busy machine and a free one seed in the same half minute. */
const SEEDS_SLOW = 2;
/** Where it stands once it is seeded, soon after, since a jump of most of a minute ends what an agent waits for on a person, and how many times slower it then runs: from the start of a minute, and slow enough that the last picture is taken before the next one. No slower than that: the hub gives work a time to end by this clock, and waits for it on the true one. */
export const STANDS = { at: MOMENT + 30_000, slow: 15 };

/** What a preview hub started now is told, so it does the work its seed left before anyone looks, and then stands still. */
export const stillHub = (): Record<string, string> => ({ [CLOCK]: JSON.stringify({ at: MOMENT, from: Date.now(), slow: SEEDS_SLOW } satisfies Clock), PREVIEW_STANDS: JSON.stringify(STANDS) });
