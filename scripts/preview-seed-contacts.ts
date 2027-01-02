/**
 * The preview hub's mail from people outside (VAN-3163): the stores of the
 * catalog hold a group of Shop Support's askers, one contact of a store
 * wrote, and two people no store knows wait for its team.
 */
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { appPrincipal } from '../packages/hub/src/auth/principal.ts';
import { MAIL_EVENT, takeAnswer } from '../packages/hub/src/events/answers.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { MAIL_ENV } from './preview-seed-mail.ts';

const CATALOG = 'https://catalog.example.com';
const ADDRESS = 'desk+support@example.com';
const STORES: Record<string, { readonly title: string; readonly contacts: string[] }> = {
  acme: { title: 'Acme', contacts: ['pat@acme.example'] },
  globex: { title: 'Globex', contacts: ['lee@globex.example'] },
  'hooli-north': { title: 'Hooli, North store', contacts: [] },
  'hooli-south': { title: 'Hooli, South store', contacts: [] },
  umbrella: { title: 'Umbrella', contacts: [] },
};
const LIST = { kind: 'store', filter: [{ field: 'stage', op: 'eq', value: 'open' }], contacts: 'contacts', address: 'email', add: 'add_store_contact' };
const SHAPES: Record<string, unknown> = {
  store: { id: 'store', title: 'Store', fields: { stage: { type: 'string', title: 'Stage' }, city: { type: 'string', title: 'City' } }, relations: { contacts: { target: 'store_contact', many: true } } },
  store_contact: { id: 'store_contact', title: 'Store contact', fields: { email: { type: 'string', title: 'Email' } } },
};
const ADD = { id: LIST.add, title: 'Add a store contact' };

interface Clause {
  readonly field: string;
  readonly value: string;
  readonly where?: readonly Clause[];
}

/** Answers the stores, their contacts, and the action that adds one; anything else goes to the next stand-in. */
export function contactsEndpoint(next: typeof fetch): typeof fetch {
  const own = async (url: URL, init?: RequestInit): Promise<unknown> => {
    const shape = /^\/v1\/blueprints\/([^/]+)$/.exec(url.pathname)?.[1];
    if (shape && SHAPES[shape]) return SHAPES[shape];
    if (url.pathname === `/v1/actions/${ADD.id}`) return { ...ADD, blueprint: 'store', inputs: { email: { type: 'string' } } };
    const body = init?.body ? (JSON.parse(String(init.body)) as { entity: { key: string }; inputs: { email: string }; sources?: { blueprint: string; clauses: Clause[] }[]; columns: string[] }) : undefined;
    if (url.pathname === `/v1/actions/${ADD.id}/run`) {
      STORES[body!.entity.key]!.contacts.push(body!.inputs.email);
      return { id: 'contact-1', action: ADD.id, state: 'succeeded' };
    }
    const asked = url.pathname === '/v1/query' ? body?.sources?.[0] : undefined;
    if (asked?.blueprint !== 'store' || !asked.clauses.some((c) => c.field === 'stage')) return undefined;
    const meets = (key: string, c: Clause): boolean => {
      const s = STORES[key]!;
      if (c.where) return s.contacts.some((a) => a.includes(c.where![0]!.value));
      return c.field === '$key' ? key === c.value : c.field === '$title' ? s.title.toLowerCase().includes(c.value.toLowerCase()) : true;
    };
    const rows = Object.entries(STORES).filter(([key]) => asked.clauses.every((c) => meets(key, c)));
    return { columns: body!.columns.map((id) => ({ id })), rows: rows.map(([key, s]) => ({ key, values: body!.columns.map((c) => (c === '$key' ? key : c === 'title' ? s.title : s.contacts)) })) };
  };
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== CATALOG) return next(input, init);
      const got = await own(url, init);
      if (got) return Response.json(got);
      const said = await next(input, init);
      // The store and the action stand among what a form offers.
      const into = url.pathname === '/v1/blueprints' ? 'blueprints' : url.pathname === '/v1/actions' && !url.searchParams.has('on') ? 'actions' : undefined;
      if (!into || !said.ok) return said;
      const all = (await said.json()) as Record<string, unknown[]>;
      return Response.json({ ...all, [into]: [...(all[into] ?? []), into === 'actions' ? ADD : { id: 'store', title: 'Store' }] });
    },
    { preconnect: next.preconnect },
  );
}

const MAILS = [
  { from: 'pat@acme.example', subject: 'The blue drill never came', text: 'We asked for two blue drills last week, and only one came. Can you look?' },
  { from: 'kim@hooli.example', subject: 'Our new till shows no prices', text: 'Hello,\n\nWe opened on Monday. The new till by the door shows every item with no price. The old one is fine.\n\nKim' },
  { from: 'offers@lamps.example', subject: 'Lamps for your store, this week only', text: 'Every lamp at half the price until Sunday.' },
] as const;

export async function seedContacts(t: TestApp, call: (method: string, path: string, body?: unknown) => Promise<unknown>, slug: string): Promise<void> {
  const lanes = [
    { name: 'Stores', holders: [], catalog: LIST, gate: { weigh: false }, targets: { answer: 4 } },
    { name: 'Everyone', holders: [], gate: { weigh: false }, targets: { answer: 1.5, resolve: 24 } },
  ];
  await call('PATCH', `/workspaces/${slug}`, { settings: { lanes, mail: ADDRESS } });
  const client = MAIL_ENV.DISPATCH_CLIENT_ID;
  for (const [i, m] of MAILS.entries()) await takeAnswer(t.ctx, appPrincipal(DEFAULT_ORG, client), client, { id: `outside-${i}`, source: `app:${client}`, type: MAIL_EVENT, data: { ...m, address: ADDRESS, medium: 'email', vouched: true, files: [] } });
}
