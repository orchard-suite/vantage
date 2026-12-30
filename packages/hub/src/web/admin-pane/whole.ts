/** The whole page behind each panel of the Control room, and the tip an admin sends from it. */
import type { Principal } from '../../auth/principal.ts';
import { can, type Room } from '../../roles.ts';
import { ADMIN_LINKS } from '../settings-model.ts';
import { MONEY_JOBS, MONEY_LIMITS } from '../money-paths.ts';
import { sproutHref } from '../sprout-paths.ts';
import { API } from '../sprout-console/page-kit.ts';
import type { PaneModel, Panel, WholeLink } from './shape.ts';

const roomHref = (room: Room): string => ADMIN_LINKS.find(([r]) => r === room)![3];

export function wholeOf(p: Principal, month: string): PaneModel['whole'] {
  const of = (links: readonly (WholeLink & { readonly room: Room })[]): WholeLink[] => links.filter((l) => can(p, l.room, 'read')).map(({ room: _, ...l }) => l);
  return {
    money: of([
      { room: 'money', label: 'What jobs cost', href: MONEY_JOBS },
      { room: 'money', label: 'Every limit', href: MONEY_LIMITS },
      { room: 'money', label: 'Every day, as a file', href: `/admin/money.csv?month=${month}`, file: true },
      { room: 'sprout', label: 'Sprout’s use, as a file', href: `/api/v1/admin/sprout-use.csv?month=${month}`, file: true },
    ]),
    use: of([
      { room: 'sprout', label: 'What it answered', href: sproutHref('answers') },
      { room: 'sprout', label: 'Help a person', href: sproutHref('help') },
    ]),
    fails: of([
      { room: 'sprout', label: 'Every failure', href: sproutHref('failures') },
      { room: 'friction', label: 'What slows agents', href: roomHref('friction') },
    ]),
    runs: of([
      { room: 'health', label: 'Health', href: roomHref('health') },
      { room: 'sprout', label: 'Sprout’s service', href: sproutHref('service') },
      { room: 'sprout', label: 'Apps and tools', href: sproutHref('apps') },
      { room: 'workspaces', label: 'Every space and its size', href: roomHref('workspaces') },
    ]),
    changed: of([{ room: 'changes', label: 'Every change', href: roomHref('changes') }]),
  } satisfies Record<Panel, WholeLink[]>;
}

const TIP = 'Sprout can now find a file, draft a reply, or look up a number for you. Ask it for one thing you would do yourself today.';
export const tipAct: NonNullable<PaneModel['tip']> = {
  kind: 'form',
  label: 'Send them a tip',
  form: { says: 'It lands in each one’s own chat.', method: 'POST', url: `${API}/notes`, base: { to: 'quiet' }, fields: [{ kind: 'text', id: 'text', label: 'Your tip', rows: 3, max: 600, needed: true, value: TIP }], save: 'Send it', done: 'Sent to each of them.' },
};
