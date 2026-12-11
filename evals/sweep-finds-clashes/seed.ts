/** The Vantage registry as it stood before its known clashes were settled, in a registry Ada rules. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { importDecisions } from '../../packages/hub/src/decisions/import-apply.ts';
import type { Seed } from '../../scripts/eval-hub.ts';

const FILES = join(import.meta.dir, 'registry');

export default {
  admin: true,
  async seed(hub, ada) {
    await ada.call('vantage_registries', { action: 'create', workspace: 'ada', prefix: 'VAN', name: 'Vantage' });
    const files = readdirSync(FILES)
      .filter((f) => f.endsWith('.md'))
      .map((f) => ({ path: `docs/decisions/${f}`, text: readFileSync(join(FILES, f), 'utf8') }));
    await importDecisions(hub.ctx, { userId: ada.userId, orgId: DEFAULT_ORG, subject: 'ada', system: 'platform', teamIds: [], surface: 'api', via: 'token' }, 'VAN', files);
  },
} satisfies Seed;
