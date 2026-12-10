/** An empty hub: Ada's own workspace holds nothing until the run saves there. */
import type { Seed } from '../../scripts/eval-hub.ts';

export default { seed: async () => undefined } satisfies Seed;
