/**
 * The preview hub's call queues (VAN-3157): a stand-in for the catalog's
 * calls, stores, their people, their screens, their tickets, and their mail
 * to the support desk, so Ada's day has a Calls lane with every way a call can go. Ada answers the
 * Payments and Orders lines and runs them, and runs the Web and Returns
 * lines too: the Web line had half an hour when its calls rang no one, and
 * the Returns line had no call today. Naming a caller keeps the answer
 * while the preview runs. The times count back from the moment it starts.
 */
type Thing = { readonly blueprint: string; readonly key: string; readonly title: string; readonly fields: Record<string, unknown>; readonly relations: Record<string, { readonly blueprint: string; readonly key: string; readonly title: string }[]> };
type Filter = { readonly and?: readonly Filter[]; readonly or?: readonly Filter[]; readonly relation?: string; readonly target?: string; readonly field?: string; readonly op?: string; readonly value?: unknown; readonly search?: string };

const CATALOG = 'https://catalog.example.com';
/** The support desk's own address (preview-seed-support.ts). */
export const SUPPORT_MAIL = 'shop-support@example.com';
/** Ada, as the catalog knows her. */
const ME = 'ada@example.com';

/** The settings the preview's hub reads its calls and its customer mail by. */
export const CALLS_ENV = {
  DAY_CALLS: JSON.stringify({
    call: 'queue_call',
    queue: 'call_queue',
    customer: { kind: 'store', relation: 'store', said: 'confirmed_store', noun: 'store' },
    contact: { kind: 'store_contact', relation: 'contact', customer: 'store' },
    none: 'no_store',
    name: 'name_caller',
    facts: [
      { label: 'Its screen went offline', icon: 'monitor', bad: true, kind: 'screen', filter: { and: [{ relation: 'store', target: '{customer}' }, { field: 'connection', op: 'eq', value: 'offline' }] }, at: 'since', teams: ['support'] },
      { label: 'Open ticket', icon: 'flag', title: 'summary', kind: 'ticket', filter: { and: [{ relation: 'store', target: '{customer}' }, { field: 'status', op: 'neq', value: 'done' }] }, at: 'created_at' },
    ],
  }),
  DESK_MAIL: JSON.stringify({ mail: 'customer_mail', customer: { kind: 'store', relation: 'store' }, contact: 'contact' }),
  DESK_PRESENCE: JSON.stringify({ presence: 'presence' }),
} as const;

const T0 = Date.now();
const DAY = 1440;
const at = (min: number): string => new Date(T0 + min * 60_000).toISOString();
const ref = (blueprint: string, key: string, title: string) => ({ blueprint, key, title });
const person = (name: string) => ref('person', `${name.toLowerCase()}@example.com`, `${name} Example`);
const team = ref('team', 'support', 'Support');

const queue = (key: string, title: string, answers: readonly string[], owner = 'Ada', fields: Thing['fields'] = {}): Thing => ({ blueprint: 'call_queue', key, title, fields, relations: { agents: answers.map(person), owner: [person(owner)], team: [team] } });
const QUEUES = [queue('payments', 'Payments line', ['Ada', 'Bob']), queue('orders', 'Orders line', ['Ada', 'Bob', 'Cy']), queue('web', 'Web line', ['Dee', 'Eve']), queue('returns', 'Returns line', ['Dee']), queue('support', 'Support line', ['Gus', 'Fay', 'Sam'], 'Hal', { hours: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => `${d} 08:00-18:00`), holidays: ['2026-12-25'] })];

const HOOLI = '+13125550142';
const NUMBERS: Readonly<Record<string, string>> = { globex: '+13125550101', umbrella: '+13125550103', acme: '+13125550104', 'initech-east': '+13125550106', 'hooli-north': HOOLI, 'hooli-south': '+13125550145' };
const STORES: Readonly<Record<string, string>> = { globex: 'Globex', umbrella: 'Umbrella', acme: 'Acme', 'initech-east': 'Initech, East store', 'hooli-north': 'Hooli, North store', 'hooli-south': 'Hooli, South store' };
const store = (key: string) => ref('store', key, STORES[key]!);
const contact = (key: string, name: string, of: string, email: string, phones: readonly string[]): Thing => ({ blueprint: 'store_contact', key, title: name, fields: { emails: [email], phones }, relations: { store: [store(of)] } });

interface Made {
  readonly min: number;
  readonly line?: string;
  readonly from?: string;
  /** The number, when nobody knows whose it is. */
  readonly number?: string;
  readonly by?: string;
  readonly talk?: number;
  readonly rang?: readonly string[];
  readonly voicemail?: true;
  readonly back?: { readonly min?: number; readonly how: 'called_back' | 'emailed' | 'caller_returned'; readonly by?: string; readonly talk?: number };
  readonly open?: boolean;
  /** It is going on now. */
  readonly live?: true;
  /** The contact who called, when their customer has more than one. */
  readonly who?: readonly [key: string, name: string];
  /** How long the message they left is, in seconds. */
  readonly message?: number;
}

const BOTH = ['Ada', 'Bob'] as const;
const busy = (line: string, by: string, mins: readonly number[]): Made[] => mins.map((min, i) => ({ min, line, by, talk: 90 + ((i * 137) % 420), number: `+1312555${String(110 + ((i * 7) % 30)).padStart(4, '0')}`, rang: [by] }));
/** What came in on the support line in one hour of the day, over its latest working days: how many Gus and Fay took, and how many rang nobody. */
const SUPPORT: readonly (readonly [hour: number, taken: number, lost: number])[] = [[8, 2, 1], [9, 5, 1], [10, 4, 0], [11, 4, 0], [12, 2, 3], [13, 4, 2], [14, 5, 0], [15, 3, 0], [16, 2, 1]];
/** The minutes from now to an hour of a day some days back, by the clock the desk works by. */
const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: 'America/Chicago' });
const [hour, minute] = clock.format(T0).split(':').map(Number) as [number, number];
const back = (days: number, h: number, m: number): number => -DAY * days + (h - hour) * 60 + m - minute;
/** The days back they came on: no Sunday is one. */
const WORKED = [1, 2, 3, 4, 5, 6].filter((d) => new Date(T0 - d * DAY * 60_000).getUTCDay() !== 0).slice(0, 4);
const support: readonly Made[] = SUPPORT.flatMap(([h, taken, lost]) => [
  ...Array.from({ length: taken }, (_, i): Made => ({ min: back(WORKED[i % 4]!, h, 4 + i * 11), line: 'support', by: h === 12 ? 'Gus' : i % 2 ? 'Fay' : 'Gus', talk: 120 + i * 70, number: `+1312555${String(160 + i)}`, rang: ['Gus', 'Fay'] })),
  ...Array.from({ length: lost }, (_, i): Made => ({ min: back(WORKED[(i + 1) % 4]!, h, 9 + i * 13), line: 'support', number: `+1312555${String(170 + i)}`, back: { min: back(WORKED[(i + 1) % 4]!, h + 1, 20), how: 'called_back', by: 'Gus', talk: 200 } })),
]);

/** The support line in the two months before that week: three or four calls a working day, mostly taken. */
const earlier: readonly Made[] = Array.from({ length: 52 }, (_, i) => 8 + i)
  .filter((d) => new Date(T0 - d * DAY * 60_000).getUTCDay() !== 0)
  .flatMap((d) =>
    Array.from({ length: 3 + (d % 2) }, (_, i): Made => {
      const n = d * 5 + i * 3;
      const min = back(d, 9 + i * 2, (n * 7) % 50);
      const from = ({ 0: 'acme', 2: 'umbrella', 4: 'globex', 7: 'acme', 9: 'initech-east', 12: 'umbrella' } as Record<number, string>)[n % 14];
      const whose = from ? { from } : { number: `+1312555${String(200 + n)}` };
      const by = ['Gus', 'Fay', 'Gus', 'Sam', 'Fay', 'Gus'][n % 6]!;
      if (n % (d > 30 ? 6 : 9) !== 4) return { min, line: 'support', ...whose, by, talk: 120 + ((n * 37) % 400), rang: [...new Set([by, n % 2 ? 'Gus' : 'Sam'])] };
      const how = n % 4 === 3 ? 'caller_returned' : 'called_back';
      return { min, line: 'support', ...whose, rang: n % 2 ? ['Sam'] : [], back: { min: min + (n % 5 === 0 ? 95 : 25), how, by: 'Gus', talk: 240 } };
    }),
  );

const CALLS: readonly Made[] = [
  ...earlier,
  ...support,
  // The support line this morning, with Gus on a call now.
  { min: -128, line: 'support', from: 'globex', by: 'Fay', talk: 300, rang: ['Gus', 'Fay'] },
  { min: -96, line: 'support', from: 'umbrella', by: 'Gus', talk: 420, rang: ['Gus', 'Fay'] },
  { min: -71, line: 'support', from: 'hooli-south', by: 'Gus', talk: 180, rang: ['Gus', 'Fay'] },
  { min: -4.2, line: 'support', from: 'acme', by: 'Gus', rang: ['Gus', 'Fay'], live: true },
  // What the support line still owes: Bob, whose ticket is open, and a store that called twice.
  { min: -88, line: 'support', from: 'acme', who: ['bob-acme', 'Bob Sample'], voicemail: true, message: 40, open: true },
  { min: -58, line: 'support', from: 'hooli-north', open: true },
  { min: -22, line: 'support', from: 'hooli-north', rang: ['Fay'], open: true },
  // Ada's own afternoon: taken, taken by a teammate, and a number nobody knows.
  { min: -304, from: 'globex', by: 'Ada', talk: 360, rang: BOTH },
  { min: -244, number: '+13125550149', by: 'Bob', talk: 240, rang: BOTH },
  { min: -192, from: 'umbrella', by: 'Ada', talk: 720, rang: BOTH },
  { min: -122, line: 'orders', number: HOOLI, by: 'Ada', talk: 130, rang: BOTH },
  { min: -50, from: 'acme', by: 'Ada', talk: 240, rang: BOTH },
  // What the team owes: carried in and mailed back, called back by a teammate, and one still owed.
  { min: -DAY - 400, number: '+13125550146', rang: BOTH, back: { min: -274, how: 'emailed' } },
  { min: -214, number: '+13125550147', rang: BOTH, back: { min: -182, how: 'called_back', by: 'Bob', talk: 420 } },
  { min: -108, line: 'orders', from: 'initech-east', voicemail: true, open: true },
  // Earlier days, so a card knows who talked with them last.
  { min: -DAY * 1.1, from: 'umbrella', by: 'Bob', talk: 200, rang: BOTH },
  { min: -DAY * 2 - 160, line: 'orders', from: 'initech-east', by: 'Bob', talk: 540, rang: BOTH },
  { min: -DAY * 9, line: 'orders', number: HOOLI, by: 'Bob', talk: 540, rang: BOTH },
  // The lines Ada runs, through the day.
  ...busy('payments', 'Bob', [-800, -760, -728, -690, -660, -600, -540, -480, -420]),
  { min: -640, from: 'hooli-south', rang: ['Bob'], back: { min: -598, how: 'called_back', by: 'Bob', talk: 300 } },
  ...busy('orders', 'Cy', [-770, -700, -668, -575, -500, -455, -430]),
  { min: -480, line: 'orders', number: '+13125550148', rang: ['Cy'], back: { min: -410, how: 'called_back', by: 'Cy', talk: 0 } },
  ...busy('web', 'Dee', [-520, -450, -394, -330]),
  { min: -812, line: 'web', number: '+13125550151', back: { min: -760, how: 'called_back', by: 'Dee', talk: 180 } },
  { min: -806, line: 'web', number: '+13125550152', open: true },
  { min: -798, line: 'web', number: '+13125550153', back: { min: -705, how: 'caller_returned', by: 'Dee', talk: 260 } },
  { min: -789, line: 'web', number: '+13125550154', open: true },
];

const callOf = (c: Made, i: number): Thing => {
  const line = QUEUES.find((q) => q.key === (c.line ?? 'payments'))!;
  const missed = !c.by;
  return {
    blueprint: 'queue_call',
    key: `call-${i}`,
    title: `Call ${i}`,
    fields: {
      started_at: at(c.min),
      ...(missed ? {} : { answered_at: at(c.min + 0.2) }),
      ...(c.live ? {} : { ended_at: at(c.min + (c.talk ?? 40) / 60) }),
      ...(missed ? { outcome: 'unanswered', callback: c.open ? 'open' : c.back?.how } : { outcome: 'answered', ...(c.talk === undefined ? {} : { talk_seconds: c.talk }) }),
      caller_number: c.number ?? NUMBERS[c.from!],
      ...(c.voicemail ? { voicemail: 'left', ...(c.message ? { voicemail_seconds: c.message } : {}) } : {}),
      ...(c.back?.min !== undefined ? { returned_at: at(c.back.min) } : {}),
      ...(c.back?.talk !== undefined ? { returned_talk_seconds: c.back.talk } : {}),
      no_store: false,
    },
    relations: { queue: [ref('call_queue', line.key, line.title)], agents: c.by ? [person(c.by)] : [], rang: (c.rang ?? []).map(person), returned_by: c.back?.by ? [person(c.back.by)] : [], store: c.from ? [store(c.from)] : [], contact: c.who ? [ref('store_contact', ...c.who)] : c.from === 'initech-east' ? [ref('store_contact', 'fay-initech', 'Fay Sample')] : [] },
  };
};

/** Mail a store sent to one person of the support desk, and nobody answered yet (VAN-3224). */
const mail = (key: string, min: number, to: string, from: string, of: string, subject: string): Thing => ({
  blueprint: 'customer_mail',
  key,
  title: subject,
  fields: { message_id: `<${key}@${of}.example>`, received_at: at(min), direction: 'inbound', sender: `${from.toLowerCase()}@${of}.example`, outside: [`${from.toLowerCase()}@${of}.example`], mailboxes: [`${to}@example.com`], subject },
  relations: { store: [store(of)], contact: [ref('store_contact', `${from.toLowerCase()}-${of}`, `${from} Sample`)] },
});

/** Twelve weeks of customer mail: more of it reaches the desk's own address each week, and what came to one person was answered by them (VAN-3224). */
const WRITERS: readonly (readonly [who: string, of: string])[] = [['Bob', 'acme'], ['Dee', 'umbrella'], ['Bob', 'acme'], ['Eve', 'initech-east'], ['Bob', 'acme'], ['Dee', 'umbrella'], ['Cy', 'globex']];
const SUBJECTS = ['A new clerk starts Monday', 'The receipt is cut off', 'Two prices on one shelf', 'The morning count', 'Who do we call on Sunday?'];
const wrote: readonly Thing[] = Array.from({ length: 167 }, (_, i) => {
  const min = back(84 - Math.floor(i / 2), i % 2 ? 14 : 9, (i * 11) % 50);
  const [who, of] = WRITERS[i % WRITERS.length]!;
  const shared = (i * 37) % 100 < 14 + i * 0.32 + (of === 'acme' ? 12 : 0);
  const to = ['gus', 'fay', 'sam'][i % 3]!;
  const address = `${who.toLowerCase()}@example.com`;
  const fields = { message_id: `<wrote-${i}@${of}.example>`, received_at: at(min), direction: 'inbound', sender: address, outside: [address], mailboxes: [shared ? SUPPORT_MAIL : `${to}@example.com`], subject: SUBJECTS[i % SUBJECTS.length] };
  const answer: Thing = { blueprint: 'customer_mail', key: `answer-${i}`, title: 'RE', fields: { message_id: `<answer-${i}@example.com>`, received_at: at(Math.min(min + (i % 6 === 0 ? 1500 : 45), -1)), direction: 'outbound', sender: `${to}@example.com`, outside: [address], mailboxes: [`${to}@example.com`], subject: `RE: ${SUBJECTS[i % SUBJECTS.length]}` }, relations: {} };
  return [{ blueprint: 'customer_mail', key: `wrote-${i}`, title: SUBJECTS[i % SUBJECTS.length]!, fields, relations: { store: [store(of)], contact: [] } }, answer];
}).flat();

/** Whether someone of the support desk is free, as the phone system last said (VAN-5108). */
const presence = (name: string, status: string, since: number): Thing => ({ blueprint: 'presence', key: name.toLowerCase(), title: name, fields: { address: `${name.toLowerCase()}@example.com`, status, since: at(since), read_at: at(600) }, relations: {} });

const THINGS: Thing[] = [
  presence('Gus', 'call', -4),
  presence('Fay', 'free', -20),
  mail('mail-1', -36, 'gus', 'Dee', 'umbrella', 'Card reader shows an error'),
  mail('mail-2', -95, 'fay', 'Sam', 'acme', 'RE: Two counts each night'),
  ...wrote,
  ...QUEUES,
  ...CALLS.map(callOf),
  ...Object.keys(STORES).map((k): Thing => ({ blueprint: 'store', key: k, title: STORES[k]!, fields: { phones: [NUMBERS[k]], shared_phones: k === 'hooli-south' ? [HOOLI] : [] }, relations: {} })),
  contact('fay-initech', 'Fay Sample', 'initech-east', 'hal@globex.example', [NUMBERS['initech-east']!]),
  contact('gus-hooli', 'Gus Sample', 'hooli-north', 'gus@hooli.example', [NUMBERS['hooli-north']!]),
  contact('eve-hooli', 'Eve Sample', 'hooli-north', 'eve@hooli.example', [NUMBERS['hooli-north']!]),
  // The people who ask the support desk for help, by the address they ask from.
  contact('bob-acme', 'Bob Sample', 'acme', 'bob@example.com', []),
  contact('dee-umbrella', 'Dee Sample', 'umbrella', 'dee@example.com', []),
  contact('eve-initech-east', 'Eve Sample', 'initech-east', 'eve@example.com', []),
  { blueprint: 'screen', key: 'screen-7', title: 'Showroom screen', fields: { connection: 'offline', since: at(-185) }, relations: { store: [store('initech-east')] } },
  { blueprint: 'ticket', key: 'TICKET-41', title: 'Screen is dark', fields: { summary: 'screen is dark', status: 'open', created_at: at(-DAY * 4) }, relations: { store: [store('initech-east')] } },
];

const same = (o: { blueprint: string; key: string }, target: string): boolean => (target === '@me' ? o.key === ME : target === o.key || target === `${o.blueprint}:${o.key}`);
function holds(t: Thing, f: Filter): boolean {
  if (f.and) return f.and.every((x) => holds(t, x));
  if (f.or) return f.or.some((x) => holds(t, x));
  if (f.search !== undefined) return t.title.toLowerCase().includes(f.search.toLowerCase());
  if (f.relation) return (t.relations[f.relation] ?? []).some((o) => f.op === 'exists' || same(o, f.target ?? ''));
  const v = t.fields[f.field ?? ''];
  if (f.op === 'contains') return Array.isArray(v) && v.includes(f.value);
  if (f.op === 'neq') return v !== f.value;
  if (f.op === 'gte') return String(v) >= String(f.value);
  if (f.op === 'lt') return String(v) < String(f.value);
  return v === f.value;
}

/** A stand-in for the catalog's calls and what a call's card reads; anything else goes to the next stand-in. */
export function callsEndpoint(next: typeof fetch): typeof fetch {
  const kinds = new Set(THINGS.map((t) => t.blueprint));
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
      if (url.origin !== CATALOG) return next(input, init);
      const kind = url.searchParams.get('blueprint') ?? '';
      if (url.pathname === '/v1/entities' && kinds.has(kind)) {
        const filter = JSON.parse(url.searchParams.get('filter') ?? '{"and":[]}') as Filter;
        const sort = url.searchParams.get('sort');
        const found = THINGS.filter((t) => t.blueprint === kind && holds(t, filter));
        if (sort) found.sort((a, b) => String(b.fields[sort.slice(1)]).localeCompare(String(a.fields[sort.slice(1)])));
        return Response.json({ entities: found.slice(0, Number(url.searchParams.get('limit') ?? 20)), total: found.length });
      }
      const one = /^\/v1\/entities\/([^/]+)\/([^/]+)$/.exec(url.pathname);
      if (one && kinds.has(one[1]!)) {
        const t = THINGS.find((x) => x.blueprint === one[1] && x.key === decodeURIComponent(one[2]!));
        return t ? Response.json(t) : Response.json({ error: 'not found' }, { status: 404 });
      }
      const plan = /^\/v1\/blueprints\/([^/]+)$/.exec(url.pathname)?.[1];
      if (plan === 'store') return Response.json({ id: 'store', title: 'Store', fields: { phones: { title: 'Phone numbers', type: 'array' } } });
      if (url.pathname === '/v1/actions/name_caller') return Response.json({ id: 'name_caller', title: 'Name a caller', blueprint: 'queue_call', inputs: {} });
      if (url.pathname === '/v1/actions/name_caller/run') {
        const asked = JSON.parse(String(init?.body ?? '{}')) as { entity: { key: string }; inputs: { customer?: string; none?: boolean } };
        const number = THINGS.find((t) => t.key === asked.entity.key)?.fields['caller_number'];
        for (const t of THINGS) if (t.blueprint === 'queue_call' && t.fields['caller_number'] === number) asked.inputs.customer ? (t.relations['confirmed_store'] = [store(asked.inputs.customer)]) : (t.fields['no_store'] = true);
        return Response.json({ id: 'run-named', state: 'succeeded', summary: asked.inputs.customer ? `Kept: this number is ${STORES[asked.inputs.customer]}` : 'Kept: this number is no store' });
      }
      return next(input, init);
    },
    { preconnect: () => undefined },
  );
}
