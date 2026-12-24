#!/usr/bin/env bun
/**
 * A stand-in for the runtime and its gate beside the speed bench's hub, so a load test
 * times what a person waits on outside the hub too: their mail, calendar,
 * and chats, read live through the gate (VAN-3157). It opens a live
 * session for anyone, and answers each Graph read with a made-up day
 * after a wait drawn from production's own gate timings (the load model's
 * `outside`), so the bench's Timeline waits as long per call as the hub in
 * real use does, while it reaches nothing outside this machine.
 *
 *   bun scripts/bench/outside.ts [--port 4900]
 *
 * It is the estate's catalog too, under `/catalog`: the hub's catalog push
 * (CATALOG_PUSH) sends it what it would send the real one, and it keeps
 * nothing, so the push's reads load the bench's database as they load the
 * busiest hub's.
 *
 * The hub points at it with JOB_RUNNER and CATALOG_PUSH (speed.ts). `GET
 * /stats` answers how many calls each session made, the waits drawn, and
 * the catalog's calls, for the bench's result; `DELETE /stats` starts the
 * count again.
 */
import { MODEL_FILE, type Model } from './perf/model.ts';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const PORT = Number(args.includes('--port') ? args[args.indexOf('--port') + 1] : 4900);
const TOKEN = process.env.OUTSIDE_TOKEN ?? '';
const TOOL = 'bench-graph-read';
const DOMAIN = 'example.com';

/** Production's gate timings, as quantiles in ms; a quick gate when the model has none. */
const gate = (JSON.parse(readFileSync(MODEL_FILE, 'utf8')) as Model).outside?.gate ?? { p50: 50, p95: 100, p99: 200, max: 400 };

/** One wait, drawn so its quantiles are production's: log-linear between the points the ledger keeps. */
export function waitOf(u: number, q: { p50: number; p95: number; p99: number; max: number }): number {
  const pts: readonly (readonly [number, number])[] = [[0, Math.max(1, q.p50 / 5)], [0.5, q.p50], [0.95, q.p95], [0.99, q.p99], [1, Math.max(q.p99, Math.min(q.max, q.p99 * 4))]];
  for (let i = 1; i < pts.length; i++) {
    const [u0, v0] = pts[i - 1]!;
    const [u1, v1] = pts[i]!;
    if (u <= u1) return Math.round(Math.exp(Math.log(v0) + ((u - u0) / (u1 - u0)) * (Math.log(v1) - Math.log(v0))));
  }
  return pts[pts.length - 1]![1];
}

/** A number from a string, the same each time, so a person's made-up day holds still between reads. */
const seed = (s: string): number => [...s].reduce((h, c) => (Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0), 2166136261);
const at = (day: string, minutes: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + minutes * 60_000).toISOString();

interface Session {
  readonly person: string;
  readonly secret: string;
  calls: number;
}
const sessions = new Map<string, Session>();
const bySecret = new Map<string, Session>();
const stats = { sessions: 0, calls: [] as number[], waits: [] as number[], catalog: 0 };
let runs = 0;

/** How many mails, meetings, and chats a busy person's day holds: enough that one read makes the calls a read in real use makes. */
const DAY = { came: 45, sent: 12, meetings: 7, chats: 14 } as const;

const colleague = (n: number): string => `person-${(n % 40) + 2}@${DOMAIN}`;
const outsider = (n: number): string => `contact-${n % 25}@vendor.example.net`;
const address = (a: string): { emailAddress: { name: string; address: string } } => ({ emailAddress: { name: a.split('@')[0]!, address: a } });

/** The day a read asks about, from its window filter. */
const dayIn = (q: Record<string, string>): string => (/(\d{4}-\d{2}-\d{2})/.exec(q.$filter ?? q.startDateTime ?? '')?.[1] ?? new Date().toISOString().slice(0, 10));

/** A made-up Graph answer for one read: its status and body, or a file. */
export function graph(person: string, path: string, q: Record<string, string>): { status: number; body?: unknown; file?: { type: string; data: string } } {
  const s = seed(person);
  const day = dayIn(q);
  let m: RegExpExecArray | null;
  if ((m = /^\/v1\.0\/me\/mailFolders\/([^/]+)$/.exec(path))) return q.$select === 'displayName' ? { status: 200, body: { displayName: `Folder ${m[1]!.slice(-2)}` } } : { status: 200, body: { id: `folder-${m[1]}` } };
  if (path === '/v1.0/organization') return { status: 200, body: { value: [{ verifiedDomains: [{ name: DOMAIN }] }] } };
  if (path === '/v1.0/me/manager') return { status: 200, body: { mail: colleague(s) } };
  if (path === '/v1.0/users') {
    const asked = [...(q.$filter ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1]!);
    return { status: 200, body: { value: asked.map((a, i) => ({ id: `user-${seed(a) % 100000}`, givenName: i % 7 ? 'Given' : null, surname: i % 7 ? 'Name' : null, mail: a })) } };
  }
  if (/^\/v1\.0\/users\/[^/]+\/photos\//.test(path)) return { status: 200, file: { type: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' } };
  if (path === '/v1.0/me/messages' || path === '/v1.0/me/mailFolders/inbox/messages')
    return { status: 200, body: { value: Array.from({ length: DAY.came }, (_, i) => ({ id: `m-${s}-${i}`, subject: `Made-up mail ${i}`, from: address(i % 3 ? colleague(s + i) : outsider(s + i)), receivedDateTime: at(day, 420 + i * 12), webLink: `https://outlook.example.com/m/${i}`, parentFolderId: i % 9 === 0 ? `folder-custom-${i % 4}` : 'folder-inbox', importance: i % 11 ? 'normal' : 'high', inferenceClassification: i % 5 ? 'focused' : 'other', conversationId: `c-${s}-${i % 20}` })) } };
  if (path === '/v1.0/me/mailFolders/sentitems/messages')
    return { status: 200, body: { value: Array.from({ length: DAY.sent }, (_, i) => ({ id: `s-${s}-${i}`, subject: `Re: Made-up mail ${i * 3}`, toRecipients: [address(i % 4 ? colleague(s + i) : outsider(s + i))], sentDateTime: at(day, 450 + i * 40), webLink: `https://outlook.example.com/s/${i}`, conversationId: `c-${s}-${i * 3 % 20}` })) } };
  if (path === '/v1.0/me/calendarView')
    return {
      status: 200,
      body: {
        value: Array.from({ length: DAY.meetings }, (_, i) => {
          const teams = i % 4 !== 3;
          return { id: `e-${s}-${i}`, subject: `Made-up meeting ${i}`, start: { dateTime: at(day, 480 + i * 60).slice(0, 19) }, end: { dateTime: at(day, 510 + i * 60).slice(0, 19) }, isAllDay: false, isCancelled: false, showAs: 'busy', responseStatus: { response: 'accepted' }, attendees: [address(person), address(colleague(s + i)), address(colleague(s + i + 1))], organizer: address(colleague(s + i)), isOnlineMeeting: teams, onlineMeetingProvider: teams ? 'teamsForBusiness' : 'unknown', onlineMeeting: teams ? { joinUrl: `https://teams.example.com/meet/${s}-${i}` } : null, webLink: `https://outlook.example.com/e/${i}` };
        }),
      },
    };
  if (path === '/v1.0/me/onlineMeetings') return { status: 200, body: { value: [{ id: `om-${seed(q.$filter ?? '')}` }] } };
  if ((m = /^\/v1\.0\/me\/onlineMeetings\/([^/]+)\/transcripts$/.exec(path))) return { status: 200, body: { value: seed(m[1]!) % 3 ? [] : [{ id: `t-${m[1]}`, createdDateTime: at(day, 485) }] } };
  if (/\/transcripts\/[^/]+\/content$/.test(path)) return { status: 200, body: Array.from({ length: 40 }, (_, i) => `00:${String(i).padStart(2, '0')}:00.000 --> 00:${String(i).padStart(2, '0')}:30.000\n<v Speaker ${i % 3}>Made-up words ${i}.</v>`).join('\n\n') };
  if (path === '/v1.0/me/chats')
    return { status: 200, body: { value: Array.from({ length: DAY.chats }, (_, i) => ({ id: `chat-${s}-${i}`, chatType: i % 3 ? 'oneOnOne' : 'group', topic: i % 3 ? null : `Made-up group ${i}`, webUrl: `https://teams.example.com/chat/${i}`, lastMessagePreview: { createdDateTime: at(day, 600 + i * 15) }, members: [{ displayName: 'Me', email: person, userId: `me-${s}` }, { displayName: `Colleague ${i}`, email: colleague(s + i), userId: `u-${s + i}` }] })) } };
  if ((m = /^\/v1\.0\/me\/chats\/([^/]+)\/messages$/.exec(path)))
    return {
      status: 200,
      body: { value: Array.from({ length: 6 }, (_, i) => (i === 0 && seed(m![1]!) % 2 ? { id: `cm-${m![1]}-${i}`, messageType: 'systemEventMessage', createdDateTime: at(day, 620 + i), eventDetail: { '@odata.type': '#microsoft.graph.callEndedEventMessageDetail', callEventType: 'call', callDuration: 'PT12M', initiator: { user: { id: `me-${s}` } }, callParticipants: [{ participant: { user: { id: `u-${s + 1}`, displayName: 'Colleague' } } }] } } : { id: `cm-${m![1]}-${i}`, messageType: 'message', createdDateTime: at(day, 620 + i) })) },
    };
  return { status: 404, body: { error: { code: 'NotFound', message: `the stand-in has no answer for ${path}` } } };
}

const json = (body: unknown, status = 200): Response => Response.json(body, { status });
const pct = (xs: readonly number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))]! : 0;
};

if (import.meta.main) {
  Bun.serve({
    port: PORT,
    idleTimeout: 120,
    async fetch(req) {
      const url = new URL(req.url);
      const auth = req.headers.get('authorization') ?? '';
      if (url.pathname === '/stats') {
        if (req.method === 'DELETE') {
          stats.sessions = 0;
          stats.calls = [];
          stats.waits = [];
          stats.catalog = 0;
          return json({});
        }
        const calls = [...stats.calls, ...[...sessions.values()].map((x) => x.calls)];
        return json({ gate, sessions: stats.sessions, callsPerSession: { p50: pct(calls, 0.5), p95: pct(calls, 0.95), max: Math.max(0, ...calls) }, waits: { n: stats.waits.length, p50: pct(stats.waits, 0.5), p95: pct(stats.waits, 0.95), p99: pct(stats.waits, 0.99), max: Math.max(0, ...stats.waits) }, catalog: stats.catalog });
      }
      // The catalog: every push is taken, a run opens with an id, and nothing is kept.
      if (url.pathname.startsWith('/catalog/')) {
        if (TOKEN && auth !== `Bearer ${TOKEN}`) return json({ error: 'not the bench' }, 401);
        stats.catalog++;
        await req.arrayBuffer();
        if (url.pathname === '/catalog/v1/ingest/runs' && req.method === 'POST') return json({ id: `run-${++runs}`, sightings: true });
        return json({});
      }
      // The runtime's events port: a live session opens for anyone, and every other event is taken and dropped.
      if (url.pathname.startsWith('/v1/')) {
        if (TOKEN && auth !== `Bearer ${TOKEN}`) return json({ error: 'not the bench' }, 401);
        if (url.pathname === '/v1/live' && req.method === 'POST') {
          const { session, person } = (await req.json()) as { session: string; person: string };
          const x: Session = { person, secret: `${crypto.randomUUID()}${crypto.randomUUID()}`, calls: 0 };
          sessions.set(session, x);
          bySecret.set(x.secret, x);
          stats.sessions++;
          return json({ session, secret: x.secret, until: new Date(Date.now() + 3_600_000).toISOString(), grant: true, tools: [{ id: TOOL, tier: 'person', product: 'graph.microsoft.com', changes: false }] });
        }
        const live = /^\/v1\/live\/([^/]+)$/.exec(url.pathname);
        if (live && req.method === 'DELETE') {
          const x = sessions.get(decodeURIComponent(live[1]!));
          if (x) {
            stats.calls.push(x.calls);
            sessions.delete(decodeURIComponent(live[1]!));
            bySecret.delete(x.secret);
          }
          return json({});
        }
        return json({}, 202);
      }
      // The gate: one read as the session's person, after a wait drawn from production's gate.
      const tool = /^\/tools\/([^/]+)\/call$/.exec(url.pathname);
      if (tool && req.method === 'POST') {
        const x = bySecret.get(auth.replace(/^Bearer /, ''));
        if (!x) return json({ error: 'no such session' }, 401);
        if (decodeURIComponent(tool[1]!) !== TOOL) return json({ state: 'refused', text: 'not a tool of this session' });
        const { inputs } = (await req.json()) as { inputs: { path: string; query?: Record<string, string> } };
        x.calls++;
        const wait = waitOf(Math.random(), gate);
        stats.waits.push(wait);
        await Bun.sleep(wait);
        const a = graph(x.person, inputs.path, inputs.query ?? {});
        if (a.file) return json({ state: 'ok', text: `${a.status}\n`, file: a.file });
        return json({ state: 'ok', text: `${a.status}\n${typeof a.body === 'string' ? a.body : JSON.stringify(a.body)}` });
      }
      return json({ error: 'not found' }, 404);
    },
  });
  console.log(`outside stand-in on :${PORT}, gate p50 ${gate.p50} ms, p95 ${gate.p95} ms, p99 ${gate.p99} ms`);
}
