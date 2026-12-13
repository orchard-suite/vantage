// Joins this machine's past sessions on its hub (VAN-3167). Before a
// session named its own run on every call, the hub named a run for each
// connection, and filed the calls that named none under their agent. This
// reads the transcripts this machine keeps, finds which session made each
// of those events (the hub call a transcript shows at that moment, on that
// item), and tells the hub: each session, and the runs or stretches of runs
// that were pieces of it. It adds each session the hub never heard of, and
// says what it could not place. Only times, item keys, the first line a
// person asked, and the folder leave this file: no other word of a session.
// Plain JavaScript with no packages, run with bun or node:
//   bun sessions-join.mjs [--dry] [--days <n>] [--projects <folder>]
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transcriptsOf } from './spend.mjs';

const ITEM = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g;
/** How far past each end of a call an event may sit, since the two machines' clocks differ. */
const SLACK_MS = 3000;
/** How long a call with no answer in the transcript is taken to have run. */
const OPEN_MS = 60_000;
const SESSIONS = 100;
const PIECES = 500;

const keysIn = (text) => new Set(text.match(ITEM) ?? []);
const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((b) => (typeof b === 'string' ? b : (b?.text ?? (b?.content ? textOf(b.content) : '')))).join('\n') : '');

/**
 * One session as its transcripts tell it, the session's own first: when it
 * started and ended, the first line its person asked, its folder, each call
 * it made to a hub with the items the call and its answer name, and whether
 * an answer came from this hub.
 * @param {string} run
 * @param {readonly string[]} transcripts
 * @param {string} hub
 */
export function readSession(run, transcripts, hub) {
  const origin = hub.replace(/\/+$/, '');
  const host = origin.replace(/^https?:\/\//, '');
  const calls = new Map();
  let started;
  let ended;
  let title;
  let dir;
  let spoke = false;
  transcripts.forEach((text, i) => {
    for (const raw of text.split('\n')) {
      if (!raw.includes('"timestamp"')) continue;
      const worth = raw.includes('"tool_use"') || raw.includes('"tool_result"') || (i === 0 && (!title || !dir));
      const stamp = worth ? undefined : /"timestamp":"([^"]+)"/.exec(raw)?.[1];
      let l;
      if (worth) {
        try {
          l = JSON.parse(raw);
        } catch {
          continue;
        }
      }
      const at = l?.timestamp ?? stamp;
      if (typeof at !== 'string') continue;
      if (i === 0 && (!l || !l.sessionId || l.sessionId === run)) {
        if (!started || at < started) started = at;
        if (!ended || at > ended) ended = at;
      }
      if (!l) continue;
      if (i === 0 && !dir && typeof l.cwd === 'string') dir = l.cwd;
      const content = l.message?.content;
      if (i === 0 && !title && l.type === 'user' && !l.isMeta && !l.isSidechain) {
        const said = (typeof content === 'string' ? content : Array.isArray(content) && content.every((b) => b?.type === 'text') ? textOf(content) : '').trim();
        if (said && !said.startsWith('<')) title = said.split('\n')[0].trim().slice(0, 200);
      }
      if (!Array.isArray(content)) continue;
      const t = Date.parse(at);
      for (const b of content) {
        if (b?.type === 'tool_use' && typeof b.id === 'string') {
          const input = JSON.stringify(b.input ?? {});
          const name = String(b.name ?? '');
          if (/vantage/i.test(name) || (name === 'Bash' && (input.includes(host) || /\bvantage\b/.test(input)))) calls.set(b.id, { from: t, to: t + OPEN_MS, keys: keysIn(input) });
        } else if (b?.type === 'tool_result' && calls.has(b.tool_use_id)) {
          const call = calls.get(b.tool_use_id);
          const answer = textOf(b.content);
          call.to = t;
          for (const k of keysIn(answer)) call.keys.add(k);
          if (answer.includes(origin)) spoke = true;
        }
      }
    }
  });
  return { run, title, started, ended, dir, spoke, calls: [...calls.values()] };
}

/**
 * Which session made each event, and so which pieces are whose. A run the
 * hub named for a connection was one session's: it goes whole to the
 * session that made more of its events than any other. A run that held
 * many sessions' calls goes by stretches: each event to the one session
 * whose call covers it, and a stretch ends at an event nobody, or more
 * than one session, could have made.
 * @param {readonly ReturnType<typeof readSession>[]} sessions
 * @param {readonly { id: string, whole: boolean }[]} parts
 * @param {readonly { part: string, position: number, at: string, key: string }[]} events
 */
export function place(sessions, parts, events) {
  const byKey = new Map();
  for (const s of sessions) for (const c of s.calls) for (const k of c.keys) (byKey.get(k) ?? byKey.set(k, []).get(k)).push({ run: s.run, from: c.from - SLACK_MS, to: c.to + SLACK_MS });
  const whose = (e) => {
    const t = Date.parse(e.at);
    const runs = new Set();
    for (const c of byKey.get(e.key) ?? []) if (t >= c.from && t <= c.to) runs.add(c.run);
    return runs.size === 1 ? [...runs][0] : undefined;
  };
  const pieces = new Map();
  const give = (run, piece) => (pieces.get(run) ?? pieces.set(run, []).get(run)).push(piece);
  const left = [];
  let placed = 0;
  for (const part of parts) {
    const mine = events.filter((e) => e.part === part.id).sort((a, b) => a.position - b.position);
    if (!mine.length) continue;
    const owners = mine.map(whose);
    if (part.whole) {
      const tally = new Map();
      for (const o of owners) if (o) tally.set(o, (tally.get(o) ?? 0) + 1);
      const ranked = [...tally].sort((a, b) => b[1] - a[1]);
      const top = ranked[0] && ranked[0][1] > (ranked[1]?.[1] ?? 0) ? ranked[0][0] : undefined;
      if (top) {
        give(top, { part: part.id });
        placed += mine.length;
      } else left.push({ part: part.id, events: mine.length, from: mine[0].at, to: mine[mine.length - 1].at });
      continue;
    }
    let open;
    let lost = 0;
    const close = () => {
      if (open) give(open.run, { part: part.id, first: open.first, last: open.last });
      open = undefined;
    };
    mine.forEach((e, i) => {
      const o = owners[i];
      if (!o) {
        close();
        lost += 1;
        return;
      }
      if (open && open.run !== o) close();
      open = open ? { ...open, last: e.position } : { run: o, first: e.position, last: e.position };
      placed += 1;
    });
    close();
    if (lost) left.push({ part: part.id, events: lost, from: mine[0].at, to: mine[mine.length - 1].at });
  }
  return { pieces, placed, left };
}

/** The sessions this machine keeps transcripts of, changed in the last `days` when given: each session's file, by its id. */
function transcriptFiles(projects, days) {
  const since = days ? Date.now() - days * 86_400_000 : 0;
  const out = [];
  if (!existsSync(projects)) return out;
  for (const folder of readdirSync(projects)) {
    const dir = join(projects, folder);
    let names;
    try {
      names = statSync(dir).isDirectory() ? readdirSync(dir) : [];
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith('.jsonl')) continue;
      const file = join(dir, name);
      if (statSync(file).mtimeMs >= since) out.push({ run: basename(name, '.jsonl'), file });
    }
  }
  return out;
}

const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/**
 * Reads the transcripts, asks the hub what waits to be placed, and joins.
 * @param {{ hub: string, token: string, projects: string, days?: number, dry?: boolean, machine?: string, fetch?: typeof fetch, log?: (line: string) => void }} o
 */
export async function joinPast(o) {
  const log = o.log ?? (() => undefined);
  const call = o.fetch ?? fetch;
  const hub = o.hub.replace(/\/+$/, '');
  const api = async (path, init = {}) => {
    const r = await call(`${hub}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${o.token}`, 'content-type': 'application/json' } });
    if (!r.ok) throw new Error(`the hub answered ${r.status} to ${path.split('?')[0]}: ${(await r.text()).slice(0, 300)}`);
    return r.json();
  };
  const sessions = [];
  for (const { run, file } of transcriptFiles(o.projects, o.days)) {
    const s = readSession(run, transcriptsOf(file), hub);
    if (s.started && s.ended) sessions.push(s);
  }
  const ours = sessions.filter((s) => s.spoke);
  log(`${sessions.length} sessions in ${o.projects}; ${ours.length} called ${hub}.`);
  if (!ours.length) return { sessions: sessions.length, called: 0, made: 0, pieces: 0, events: 0, left: [], refused: [] };
  const from = ours.reduce((a, s) => (s.started < a ? s.started : a), ours[0].started);
  const to = new Date(Date.now() + 60_000).toISOString();
  const parts = [];
  const events = [];
  for (let after = 0; after !== undefined; ) {
    const page = await api(`/past-sessions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&after=${after}`);
    if (!parts.length) parts.push(...page.parts);
    events.push(...page.events);
    after = page.next;
  }
  const placed = place(ours, parts, events);
  log(`${events.length} events wait in ${parts.length} runs the hub named; ${placed.placed} are placed.`);
  for (const l of placed.left) log(`  not placed: ${l.events} events of ${l.part}, ${l.from} to ${l.to}: no one session's hub call covers them.`);
  const seat = (s) => ({ machine: o.machine ?? hostname(), app: 'Claude Code', ...(s.dir ? { dir: s.dir.slice(0, 1000) } : {}) });
  // A session with more pieces than one call takes is sent again with the rest: a join sent twice changes nothing.
  const sends = ours.flatMap((s) => {
    const mine = placed.pieces.get(s.run) ?? [];
    return (mine.length ? chunks(mine, PIECES) : [[]]).map((pieces) => ({ run: s.run, ...(s.title ? { title: s.title } : {}), started: s.started, ended: s.ended, seat: seat(s), pieces }));
  });
  const total = { sessions: sessions.length, called: ours.length, made: 0, pieces: 0, events: 0, left: placed.left, refused: [] };
  if (o.dry) {
    log(`Dry run: ${sends.length} joins not sent.`);
    return { ...total, pieces: [...placed.pieces.values()].reduce((n, p) => n + p.length, 0), events: placed.placed };
  }
  for (const batch of chunks(sends, SESSIONS)) {
    const answer = await api('/past-sessions', { method: 'POST', body: JSON.stringify({ sessions: batch }) });
    for (const s of answer.sessions) {
      total.made += s.made ? 1 : 0;
      total.pieces += s.pieces;
      total.events += s.events;
      for (const why of s.refused) total.refused.push(why);
    }
  }
  log(`Joined: ${total.made} sessions the hub lacked are added; ${total.pieces} pieces with ${total.events} events are under their sessions.`);
  for (const why of total.refused) log(`  left as it was: ${why}`);
  return total;
}

/** One field of the login file `vantage login` writes. */
const field = (text, name) => new RegExp(`"${name}"\\s*:\\s*"([^"]*)"`).exec(text)?.[1];

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  const args = process.argv.slice(2);
  const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const link = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'vantage', 'hub.json');
  const saved = existsSync(link) ? readFileSync(link, 'utf8') : '';
  const hub = field(saved, 'url');
  const token = field(saved, 'token');
  if (!hub || !token) {
    console.error(`No hub login at ${link}. Sign this machine in to its hub first, then run this again.`);
    process.exit(1);
  }
  const days = Number(value('--days'));
  joinPast({
    hub,
    token,
    projects: value('--projects') ?? join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects'),
    ...(days > 0 ? { days } : {}),
    dry: args.includes('--dry'),
    log: (line) => console.log(line),
  }).catch((e) => {
    console.error(String(e?.message ?? e));
    process.exit(1);
  });
}
