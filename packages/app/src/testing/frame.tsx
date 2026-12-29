/**
 * A reader's frame for a component test, from the fixture world: one
 * personal space and one team space they write in, every preference at its
 * default, and a page drawn inside the app's providers with it seeded.
 */
import { normalAddress } from '../../../hub/src/auth/address.ts';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { defaultPrefs } from '../../../hub/src/prefs/model.ts';
import type { ShellSpace } from '../../../hub/src/web/shell-data.ts';
import { emptyWords } from '../../../hub/src/widgets/empty.ts';
import { FRAME_KEY, adopt, type FrameModel } from '../lib/frame.ts';

const space = (slug: string, o: Partial<ShellSpace> = {}): ShellSpace => ({ slug, kinds: [], registries: [], author: true, journal: false, own: false, personal: false, area: false, mirror: false, held: false, ...o });

/** The frame a test starts from; `o` changes any part. */
export function testFrame(o: Partial<FrameModel> = {}): FrameModel {
  return {
    user: { id: 'u-1', name: 'user@example.com', email: 'user@example.com', who: normalAddress('user@example.com')!, signOut: true, admin: false, hub: false, makesWorkspaces: true, theme: 'system' },
    workspaces: [
      { slug: 'me', name: 'A User', count: 2 },
      { slug: 'harbor', name: 'Harbor', count: 3 },
    ],
    beyond: [],
    sharedCount: 3,
    starredCount: 0,
    shell: {
      prefs: defaultPrefs(),
      starred: [],
      scopes: [],
      spaces: {
        me: space('me', { own: true, personal: true, journal: true }),
        harbor: space('harbor', { kinds: [{ address: 'harbor/harbor-work', name: 'Harbor work', count: 4, goal: false }], registries: [{ prefix: 'HAR', name: 'Harbor records', count: 1, categories: [{ digit: 1, name: 'Platform' }] }] }),
      },
      badges: { inbox: 0, agents: 0 },
      recent: [],
      facts: { agents: true, work: true, programs: true, goals: true },
      empty: emptyWords({}),
    },
    agents: { mcpUrl: 'https://hub.example/mcp', ways: [] },
    csrf: 'token',
    people: { 'user@example.com': 'A User' },
    faces: {},
    accounts: {},
    zone: 'UTC',
    version: '0.0.0',
    sprout: { configured: true, writes: true },
    ...o,
  };
}

/** Draws `ui` with the frame seeded, as the app's entry seeds it. */
export function drawIn(ui: ReactNode, frame: FrameModel = testFrame()): ReturnType<typeof render> & { readonly client: QueryClient } {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(FRAME_KEY, adopt(frame));
  return { ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>), client };
}
