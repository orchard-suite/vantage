/** An empty hub: Ada's own workspace holds nothing, and no workspace holds the service she asks about. */
import type { Seed } from '../../scripts/eval-hub.ts';

export default { seed: async () => undefined } satisfies Seed;
