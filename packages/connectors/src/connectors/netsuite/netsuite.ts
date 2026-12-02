/**
 * Reads NetSuite through SuiteQL (VAN-3097): a time source, a month at a
 * time. It reads hours and planned hours from time transactions, summed by
 * employee, project, task, service item, and day inside NetSuite; the
 * projects, tasks, and service items those rows charge; employees and their
 * working calendars; and each project's labor cost by month, summed inside
 * NetSuite so no rate and no cost by person leaves it. It writes nothing.
 *
 * It signs in with token-based authentication (OAuth 1.0a, HMAC-SHA256) or
 * with OAuth 2.0 client credentials (a JWT signed with the integration's
 * certificate key, PS256). Every query is SuiteQL the config may replace,
 * so an account whose records differ needs no code: `{from}` and `{to}`
 * stand for the period's first day and the day after its last.
 */
import { constants, createHmac, createPrivateKey, randomBytes, sign } from 'node:crypto';
import { z } from 'zod';
import { HttpError, fetchJson, type ConnectorContext } from '../../connector.ts';
import { ExpectedSchema, timeConnector, type Calendar, type ChargeLine, type Hours, type LaborCost, type TimePeriod, type TimePerson, type TimeSource } from '../../time.ts';

const Secret = z.string().min(1).describe('A secret reference');

export const NetsuiteAuthSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('tba'), consumerKey: Secret, consumerSecret: Secret, tokenId: Secret, tokenSecret: Secret }).strict(),
  z.object({ kind: z.literal('m2m'), clientId: Secret, certificateId: z.string().min(1).describe("The certificate's id as NetSuite lists it"), privateKey: Secret.describe('The PEM private key of that certificate') }).strict(),
]);

/** The queries a config may replace, by what they read. */
export const QUERIES = ['people', 'calendars', 'nonWorking', 'hours', 'planned', 'labor', 'projects', 'tasks', 'items'] as const;
export type QueryName = (typeof QUERIES)[number];

export const NetsuiteConfigSchema = z
  .object({
    account: z.string().regex(/^[A-Za-z0-9_-]+$/).describe('The account id, such as 1234567 or 1234567_SB1'),
    auth: NetsuiteAuthSchema,
    months: z.number().int().min(1).max(24).default(3).describe('How many months back to read, the month under way among them; each run replaces them whole'),
    currency: z.string().regex(/^[A-Z]{3}$/).default('USD').describe('The currency labor cost is in'),
    expected: ExpectedSchema.default({ hoursPerDay: 8, workdays: [1, 2, 3, 4, 5] }).describe("The organization's expected hours, for a person with no work calendar and as the least a working day holds"),
    taskCode: z.string().regex(/^[a-z][a-z0-9_]*$/).optional().describe("The project task field that holds its task code, such as custevent_task_code; without it, lines carry none"),
    queries: z.object(Object.fromEntries(QUERIES.map((q) => [q, z.string().min(1).max(4000).optional()])) as Record<QueryName, z.ZodOptional<z.ZodString>>).strict().default({}).describe('SuiteQL that replaces a default query, for an account whose records differ'),
  })
  .strict();

export type NetsuiteConfig = z.output<typeof NetsuiteConfigSchema>;

/** The default SuiteQL. Hours and labor cost are summed in NetSuite: one row per person, line, and day, and one per project and month. */
export const DEFAULT_QUERIES: Readonly<Record<QueryName, string>> = {
  people: 'SELECT e.id, e.entityid, e.firstname, e.lastname, e.email, e.workcalendar, e.isinactive FROM employee e',
  calendars: 'SELECT c.id, c.name, c.workhoursperday, c.sunday, c.monday, c.tuesday, c.wednesday, c.thursday, c.friday, c.saturday FROM workcalendar c',
  nonWorking: "SELECT h.workcalendar, TO_CHAR(h.exceptiondate, 'YYYY-MM-DD') AS day FROM workcalendarholiday h WHERE h.exceptiondate >= TO_DATE('{from}', 'YYYY-MM-DD') AND h.exceptiondate < TO_DATE('{to}', 'YYYY-MM-DD')",
  hours: timeQuery('A'),
  planned: timeQuery('P'),
  labor: "SELECT t.customer AS project, TO_CHAR(t.trandate, 'YYYY-MM') AS month, SUM(t.hours * e.laborcost) AS amount FROM timebill t JOIN employee e ON e.id = t.employee WHERE t.trandate >= TO_DATE('{from}', 'YYYY-MM-DD') AND t.trandate < TO_DATE('{to}', 'YYYY-MM-DD') AND t.timetype = 'A' GROUP BY t.customer, TO_CHAR(t.trandate, 'YYYY-MM')",
  projects: 'SELECT j.id, j.entityid, j.companyname FROM job j WHERE j.id IN ({ids})',
  tasks: 'SELECT pt.id, pt.title{taskCode} FROM projecttask pt WHERE pt.id IN ({ids})',
  items: 'SELECT i.id, i.itemid FROM item i WHERE i.id IN ({ids})',
};

function timeQuery(type: 'A' | 'P'): string {
  return `SELECT t.employee AS person, t.customer AS project, t.casetaskevent AS task, t.item AS item, TO_CHAR(t.trandate, 'YYYY-MM-DD') AS day, SUM(t.hours) AS hours FROM timebill t WHERE t.trandate >= TO_DATE('{from}', 'YYYY-MM-DD') AND t.trandate < TO_DATE('{to}', 'YYYY-MM-DD') AND t.timetype = '${type}' GROUP BY t.employee, t.customer, t.casetaskevent, t.item, TO_CHAR(t.trandate, 'YYYY-MM-DD')`;
}

/** The most rows SuiteQL answers a page, and the most ids one IN list names. */
export const PAGE = 1000;
const IDS = 500;

/** Where the account's REST services answer: its id in lower case, an underscore as a hyphen. */
export const hostOf = (account: string): string => `https://${account.toLowerCase().replace(/_/g, '-')}.suitetalk.api.netsuite.com`;

const enc = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** The OAuth 1.0a signature base string (RFC 5849 3.4.1): the method, the URL with no query, and every parameter sorted. */
export function baseString(method: string, url: string, params: readonly (readonly [string, string])[]): string {
  const u = new URL(url);
  const all = [...params, ...[...u.searchParams.entries()]].map(([k, v]): [string, string] => [enc(k), enc(v)]).sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1));
  return [method.toUpperCase(), enc(`${u.protocol}//${u.host}${u.pathname}`), enc(all.map(([k, v]) => `${k}=${v}`).join('&'))].join('&');
}

/** The Authorization header token-based authentication signs for one request. */
export function tbaHeader(a: { method: string; url: string; realm: string; consumerKey: string; consumerSecret: string; tokenId: string; tokenSecret: string; timestamp: number; nonce: string }): string {
  const oauth: [string, string][] = [['oauth_consumer_key', a.consumerKey], ['oauth_token', a.tokenId], ['oauth_signature_method', 'HMAC-SHA256'], ['oauth_timestamp', String(a.timestamp)], ['oauth_nonce', a.nonce], ['oauth_version', '1.0']];
  const signature = createHmac('sha256', `${enc(a.consumerSecret)}&${enc(a.tokenSecret)}`).update(baseString(a.method, a.url, oauth)).digest('base64');
  const signed: [string, string][] = [...oauth, ['oauth_signature', signature]];
  return `OAuth realm="${a.realm}", ${signed.map(([k, v]) => `${k}="${enc(v)}"`).join(', ')}`;
}

const b64url = (b: Buffer | string): string => Buffer.from(b).toString('base64url');

/** The client assertion OAuth 2.0 client credentials sends: a JWT the certificate's key signs with PS256. */
export function clientAssertion(a: { clientId: string; certificateId: string; privateKey: string; audience: string; now: Date }): string {
  const iat = Math.floor(a.now.getTime() / 1000);
  const head = b64url(JSON.stringify({ alg: 'PS256', typ: 'JWT', kid: a.certificateId }));
  const body = b64url(JSON.stringify({ iss: a.clientId, scope: ['rest_webservices'], aud: a.audience, iat, exp: iat + 300 }));
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: createPrivateKey(a.privateKey), padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 });
  return `${head}.${body}.${b64url(sig)}`;
}

type Row = Record<string, string | number | null | undefined>;
type Authorize = (method: string, url: string) => Promise<string>;

/** How the run signs each request. */
async function authorizer(ctx: ConnectorContext<NetsuiteConfig>): Promise<Authorize> {
  const { auth, account } = ctx.config;
  if (auth.kind === 'tba') {
    const [consumerKey, consumerSecret, tokenId, tokenSecret] = await Promise.all([auth.consumerKey, auth.consumerSecret, auth.tokenId, auth.tokenSecret].map((r) => ctx.secrets(r)));
    const realm = account.toUpperCase().replace(/-/g, '_');
    return async (method, url) => tbaHeader({ method, url, realm, consumerKey: consumerKey!, consumerSecret: consumerSecret!, tokenId: tokenId!, tokenSecret: tokenSecret!, timestamp: Math.floor(ctx.now().getTime() / 1000), nonce: randomBytes(16).toString('hex') });
  }
  const tokenUrl = `${hostOf(account)}/services/rest/auth/oauth2/v1/token`;
  const assertion = clientAssertion({ clientId: await ctx.secrets(auth.clientId), certificateId: auth.certificateId, privateKey: await ctx.secrets(auth.privateKey), audience: tokenUrl, now: ctx.now() });
  const form = new URLSearchParams({ grant_type: 'client_credentials', client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: assertion });
  const t = await fetchJson<{ access_token: string }>(ctx, tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() });
  return async () => `Bearer ${t.access_token}`;
}

/** Every row one SuiteQL query answers, page by page. */
async function suiteql(ctx: ConnectorContext<NetsuiteConfig>, authorize: Authorize, q: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const url = `${hostOf(ctx.config.account)}/services/rest/query/v1/suiteql?limit=${PAGE}&offset=${offset}`;
    const page = await fetchJson<{ items?: Row[]; hasMore?: boolean }>(ctx, url, { method: 'POST', headers: { authorization: await authorize('POST', url), 'content-type': 'application/json', prefer: 'transient' }, body: JSON.stringify({ q }) });
    out.push(...(page.items ?? []));
    if (!page.hasMore) return out;
  }
}

const text = (v: Row[string]): string | undefined => (v === null || v === undefined || v === '' ? undefined : String(v));
const num = (v: Row[string]): number => Number(v ?? 0) || 0;
const yes = (v: Row[string]): boolean => v === 'T' || v === 'true';
const lineId = (r: Row): string => [text(r['project']) ?? '', text(r['task']) ?? '', text(r['item']) ?? ''].join(':');
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

/** One period of NetSuite: the queries filled in, run, and turned into the time interface's rows. */
async function readPeriod(ctx: ConnectorContext<NetsuiteConfig>, period: TimePeriod) {
  const authorize = await authorizer(ctx);
  const query = (name: QueryName, ids?: readonly string[]): string =>
    (ctx.config.queries[name] ?? DEFAULT_QUERIES[name]).replaceAll('{from}', period.from).replaceAll('{to}', period.to).replaceAll('{taskCode}', ctx.config.taskCode ? `, pt.${ctx.config.taskCode} AS taskcode` : '').replaceAll('{ids}', (ids ?? []).map((i) => `'${i.replace(/'/g, "''")}'`).join(', '));
  const run = (name: QueryName, ids?: readonly string[]): Promise<Row[]> => suiteql(ctx, authorize, query(name, ids));
  const byIds = async (name: QueryName, ids: readonly string[]): Promise<Map<string, Row>> => {
    const out = new Map<string, Row>();
    for (let i = 0; i < ids.length; i += IDS) for (const r of await run(name, ids.slice(i, i + IDS))) out.set(String(r['id']), r);
    return out;
  };
  const warnings: string[] = [];
  const actual = await run('hours');
  const plan = await run('planned');
  const charged = [...actual, ...plan];
  const ids = (k: string): string[] => [...new Set(charged.flatMap((r) => (text(r[k]) ? [text(r[k])!] : [])))].sort();
  const [projects, tasks, items] = [await byIds('projects', ids('project')), await byIds('tasks', ids('task')), await byIds('items', ids('item'))];
  const lines = new Map<string, ChargeLine>();
  for (const r of charged) {
    const id = lineId(r);
    if (lines.has(id) || !text(r['project'])) continue;
    const p = projects.get(text(r['project'])!);
    const t = text(r['task']) ? tasks.get(text(r['task'])!) : undefined;
    const it = text(r['item']) ? items.get(text(r['item'])!) : undefined;
    lines.set(id, {
      id,
      project: text(r['project'])!,
      projectId: text(p?.['entityid']) ?? text(r['project'])!,
      ...(text(p?.['companyname']) ? { projectName: text(p?.['companyname'])! } : {}),
      ...(text(r['task']) ? { task: text(r['task'])! } : {}),
      ...(text(t?.['title']) ? { taskName: text(t?.['title'])! } : {}),
      ...(text(t?.['taskcode']) ? { taskCode: text(t?.['taskcode'])! } : {}),
      ...(text(it?.['itemid']) ? { serviceItem: text(it?.['itemid'])! } : {}),
    });
  }
  const hoursOf = (rows: readonly Row[]): Hours[] => rows.flatMap((r) => (text(r['person']) && text(r['project']) && text(r['day']) ? [{ person: text(r['person'])!, line: lineId(r), day: text(r['day'])!, hours: num(r['hours']) }] : []));
  const people: TimePerson[] = (await run('people')).map((r) => ({
    id: String(r['id']),
    name: [text(r['firstname']), text(r['lastname'])].filter(Boolean).join(' ') || text(r['entityid']) || String(r['id']),
    ...(text(r['email']) ? { email: text(r['email'])!.toLowerCase() } : {}),
    ...(text(r['workcalendar']) ? { calendar: text(r['workcalendar'])! } : {}),
    active: !yes(r['isinactive']),
  }));
  let off: Row[] = [];
  try {
    off = await run('nonWorking');
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 400) throw err;
    warnings.push(`NetSuite refused the query for days off the calendars name (${err.message.slice(0, 200)}); capacity counts every working weekday. Set queries.nonWorking to the account's own`);
  }
  const calendars: Calendar[] = (await run('calendars')).map((r) => ({
    id: String(r['id']),
    ...(text(r['name']) ? { name: text(r['name'])! } : {}),
    hoursPerDay: num(r['workhoursperday']),
    workdays: WEEKDAYS.flatMap((d, i) => (yes(r[d]) ? [i] : [])),
    nonWorking: off.filter((o) => text(o['workcalendar']) === String(r['id']) && text(o['day'])).map((o) => text(o['day'])!).sort(),
  }));
  // Labor cost leaves as a project's total for a month, and only those three columns are read: no rate or cost by person can ride along.
  const labor: LaborCost[] = (await run('labor')).flatMap((r) => (text(r['project']) && text(r['month']) ? [{ project: text(r['project'])!, month: text(r['month'])!, amount: Math.round(num(r['amount']) * 100) / 100, currency: ctx.config.currency }] : []));
  return { people, lines: [...lines.values()], calendars, hours: hoursOf(actual), planned: hoursOf(plan), labor, warnings };
}

export const netsuiteSource: TimeSource<NetsuiteConfig> = { id: 'netsuite', configSchema: NetsuiteConfigSchema, read: readPeriod };

export const netsuiteConnector = timeConnector(netsuiteSource);
