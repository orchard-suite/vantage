/** The NetSuite time source (VAN-3097), against answers shaped like SuiteQL's: read only, a month a push, labor cost as a project's total. */
import { expect, test } from 'bun:test';
import { createHash, createPublicKey, generateKeyPairSync, verify, constants } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FetchLike } from '../../connector.ts';
import { drain, fixtureContext } from '../../testing.ts';
import { BatchSchema } from '../../batch.ts';
import { monthsBack } from '../../time.ts';
import { baseString, clientAssertion, hostOf, netsuiteConnector, NetsuiteConfigSchema, tbaHeader, type NetsuiteConfig } from './netsuite.ts';

const dir = `${import.meta.dir}/fixtures`;
const fixture = (name: string): string => readFileSync(`${dir}/${name}`, 'utf8');

interface Call { url: string; method: string; headers: Record<string, string>; body: string }

/** Answers each SuiteQL query by the table it reads, the way the account would, and keeps every call. */
function suiteqlFetch(over: { nonWorking?: number } = {}): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])), body });
    const json = (file: string, status = 200): Response => new Response(fixture(file), { status, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/oauth2/v1/token')) return json('oauth-answer.json');
    const q = body ? (JSON.parse(body) as { q: string }).q : '';
    const offset = new URL(url).searchParams.get('offset');
    if (/FROM timebill t WHERE/.test(q) && q.includes("timetype = 'A'") && !q.includes('laborcost')) return json(`hours-${offset}.json`);
    if (q.includes("timetype = 'P'")) return json('planned.json');
    if (q.includes('laborcost')) return json('labor.json');
    if (q.includes('FROM job')) return json('projects.json');
    if (q.includes('FROM projecttask')) return json('tasks.json');
    if (q.includes('FROM item')) return json('items.json');
    if (q.includes('FROM employee')) return json('people.json');
    if (q.includes('FROM workcalendarholiday')) return over.nonWorking ? new Response('{"o:errorDetails":[{"detail":"Unknown identifier"}]}', { status: over.nonWorking }) : json('nonworking.json');
    if (q.includes('FROM workcalendar')) return json('calendars.json');
    return new Response('{}', { status: 404 });
  };
  return { fetch, calls };
}

const tba = { kind: 'tba', consumerKey: 'ck', consumerSecret: 'cs', tokenId: 'ti', tokenSecret: 'ts' };
const secrets = { ck: 'test-consumer', cs: 'test-consumer-secret', ti: 'test-token', ts: 'test-token-secret' };
const config = (over: Record<string, unknown> = {}): NetsuiteConfig => NetsuiteConfigSchema.parse({ account: '1234567_SB1', auth: tba, months: 1, ...over });

test('NetSuite reads each month asked for as one push of hours, lines, people, calendars, and labor cost, a replaced query in its place', async () => {
  // reads a month as one push: hours and planned hours by person, line, and day, the lines they charge, people, calendars, and labor cost
  {
    const f = suiteqlFetch();
    const batches = await drain(netsuiteConnector.discover(fixtureContext(config(), f.fetch, secrets)));
    expect(batches).toHaveLength(1);
    const b = BatchSchema.parse(batches[0]);
    const t = b.time!;
    expect(b.partial).toBe(true);
    expect(t.periods).toEqual([{ from: '2026-10-01', to: '2026-11-01' }]);
    // Hours come back across two pages.
    expect(t.hours).toEqual([
      { person: '101', line: '501:7001:33', day: '2026-10-01', hours: 6.5 },
      { person: '101', line: '501:7002:33', day: '2026-10-01', hours: 1.5 },
      { person: '102', line: '502::34', day: '2026-10-02', hours: 8 },
    ]);
    expect(t.planned).toEqual([{ person: '101', line: '501:7001:33', day: '2026-10-02', hours: 8 }]);
    expect(t.lines.find((l) => l.id === '501:7001:33')).toEqual({ id: '501:7001:33', project: '501', projectId: 'PRJ-1042', projectName: 'Beacon', task: '7001', taskName: 'Build', taskCode: 'DEV', serviceItem: 'Engineering' });
    expect(t.lines.find((l) => l.id === '502::34')).toMatchObject({ projectId: 'PRJ-2001', serviceItem: 'Design' });
    expect(t.people).toEqual([
      { id: '101', name: 'Ada Example', email: 'ada@example.com', calendar: '1', active: true },
      { id: '102', name: 'Bob Sample', email: 'bob@example.com', active: true },
    ]);
    expect(t.calendars).toEqual([{ id: '1', name: 'Standard', hoursPerDay: 7.5, workdays: [1, 2, 3, 4, 5], nonWorking: ['2026-10-12'] }]);
    expect(t.labor).toEqual([{ project: '501', month: '2026-10', amount: 1234.57, currency: 'USD' }, { project: '502', month: '2026-10', amount: 800, currency: 'USD' }]);
    // Read only: every call is a SuiteQL query, and the labor query sums inside NetSuite, so no rate or cost by person leaves it.
    expect(f.calls.every((c) => c.url.startsWith(`${hostOf('1234567_SB1')}/services/rest/query/v1/suiteql?`) && c.method === 'POST' && c.headers['prefer'] === 'transient')).toBe(true);
    const labor = f.calls.map((c) => (JSON.parse(c.body) as { q: string }).q).find((q) => q.includes('laborcost'))!;
    expect(labor).toMatch(/SUM\(t\.hours \* e\.laborcost\) AS amount .* GROUP BY t\.customer, TO_CHAR\(t\.trandate, 'YYYY-MM'\)$/);
    expect(JSON.stringify(t)).not.toContain('laborcost');
    // The period is in every dated query.
    expect(f.calls.filter((c) => c.body.includes("TO_DATE('2026-10-01', 'YYYY-MM-DD')") && c.body.includes("TO_DATE('2026-11-01', 'YYYY-MM-DD')")).length).toBe(5);
  }
  // reads the months a config asks for, oldest first, one push each
  {
    const batches = await drain(netsuiteConnector.discover(fixtureContext(config({ months: 3 }), suiteqlFetch().fetch, secrets)));
    expect(batches.map((b) => b.time!.periods[0]!.from)).toEqual(['2026-08-01', '2026-09-01', '2026-10-01']);
    expect(monthsBack(new Date('2026-01-15T00:00:00Z'), 2)).toEqual([{ from: '2025-12-01', to: '2026-01-01' }, { from: '2026-01-01', to: '2026-02-01' }]);
  }
  // a query the config replaces runs in its place; a calendar's days off NetSuite will not read become a warning, never a failure
  {
    const f = suiteqlFetch({ nonWorking: 400 });
    const batches = await drain(netsuiteConnector.discover(fixtureContext(config({ taskCode: 'custevent_task_code', queries: { people: 'SELECT e.id, e.email FROM employee e WHERE e.isinactive = \'F\'' } }), f.fetch, secrets)));
    expect(batches[0]!.warnings?.[0]).toContain('days off the calendars name');
    expect(batches[0]!.time!.calendars[0]!.nonWorking).toEqual([]);
    const qs = f.calls.map((c) => (JSON.parse(c.body) as { q: string }).q);
    expect(qs).toContain("SELECT e.id, e.email FROM employee e WHERE e.isinactive = 'F'");
    expect(qs.find((q) => q.includes('FROM projecttask'))).toBe("SELECT pt.id, pt.title, pt.custevent_task_code AS taskcode FROM projecttask pt WHERE pt.id IN ('7001', '7002')");
    expect(batches[0]!.time!.lines.find((l) => l.task === '7002')?.taskCode).toBe('QA');
  }
});

test('NetSuite signs every request: token auth with HMAC-SHA256, or client credentials with a PS256 assertion', async () => {
  // token-based authentication signs every request with HMAC-SHA256, its realm the account
  {
    // The signature base string of RFC 5849, section 3.4.1.1.
    expect(baseString('POST', 'http://example.com/request?b5=%3D%253D&a3=a&c%40=&a2=r%20b', [['c2', ''], ['a3', '2 q'], ['oauth_consumer_key', '9djdj82h48djs9d2'], ['oauth_token', 'kkk9d7dh3k39sjv7'], ['oauth_signature_method', 'HMAC-SHA1'], ['oauth_timestamp', '137131201'], ['oauth_nonce', '7d8f3e4a']])).toBe(
      'POST&http%3A%2F%2Fexample.com%2Frequest&a2%3Dr%2520b%26a3%3D2%2520q%26a3%3Da%26b5%3D%253D%25253D%26c%2540%3D%26c2%3D%26oauth_consumer_key%3D9djdj82h48djs9d2%26oauth_nonce%3D7d8f3e4a%26oauth_signature_method%3DHMAC-SHA1%26oauth_timestamp%3D137131201%26oauth_token%3Dkkk9d7dh3k39sjv7',
    );
    const url = `${hostOf('1234567_SB1')}/services/rest/query/v1/suiteql?limit=1000&offset=0`;
    const h = tbaHeader({ method: 'POST', url, realm: '1234567_SB1', consumerKey: 'ck', consumerSecret: 'cs', tokenId: 'tk', tokenSecret: 'ts', timestamp: 1700000000, nonce: 'n1' });
    expect(h.startsWith('OAuth realm="1234567_SB1", oauth_consumer_key="ck", oauth_token="tk", oauth_signature_method="HMAC-SHA256", oauth_timestamp="1700000000", oauth_nonce="n1", oauth_version="1.0", oauth_signature="')).toBe(true);
    const f = suiteqlFetch();
    await drain(netsuiteConnector.discover(fixtureContext(config(), f.fetch, secrets)));
    expect(f.calls[0]!.headers['authorization']).toMatch(/^OAuth realm="1234567_SB1", oauth_consumer_key="test-consumer", oauth_token="test-token", oauth_signature_method="HMAC-SHA256"/);
    expect(hostOf('1234567_SB1')).toBe('https://1234567-sb1.suitetalk.api.netsuite.com');
    expect(createHash('sha256').update(h).digest('hex')).toHaveLength(64);
  }
  // client credentials sign a PS256 assertion with the certificate key and send the token it buys
  {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const jwt = clientAssertion({ clientId: 'client-1', certificateId: 'cert-1', privateKey: pem, audience: 'https://1234567.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/token', now: new Date('2026-10-28T10:00:00Z') });
    const [head, body, sig] = jwt.split('.') as [string, string, string];
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ alg: 'PS256', typ: 'JWT', kid: 'cert-1' });
    expect(JSON.parse(Buffer.from(body, 'base64url').toString())).toMatchObject({ iss: 'client-1', scope: ['rest_webservices'], exp: 1793181900 });
    expect(verify('sha256', Buffer.from(`${head}.${body}`), { key: createPublicKey(publicKey.export({ type: 'spki', format: 'pem' })), padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(sig, 'base64url'))).toBe(true);
    const f = suiteqlFetch();
    await drain(netsuiteConnector.discover(fixtureContext(config({ auth: { kind: 'm2m', clientId: 'cid', certificateId: 'cert-1', privateKey: 'pk' } }), f.fetch, { cid: 'client-1', pk: pem })));
    expect(f.calls[0]!.url).toBe('https://1234567-sb1.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/token');
    expect(f.calls[0]!.body).toContain('grant_type=client_credentials');
    expect(f.calls[1]!.headers['authorization']).toBe('Bearer m2m-access');
  }
});

