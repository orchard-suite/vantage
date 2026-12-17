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
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ITEM = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g;
/** How far past each end of a call an event may sit, since the two machines' clocks differ a little: measured on two hubs, 99 in 100 events sit inside the call that made them with none. */
const SLACK_MS = 500;
/** How long a call with no answer in the transcript is taken to have run. */
const OPEN_MS = 60_000;
const SESSIONS = 100;
const PIECES = 500;

const MINUTE = 60_000;

/**
 * A session's transcript, then each of its helper agents' beside it.
 * @param {string} transcript
 * @returns {string[]}
 */
function transcriptsOf(transcript) {
  const helpers = join(dirname(transcript), basename(transcript, '.jsonl'), 'subagents');
  const more = existsSync(helpers) ? readdirSync(helpers).filter((f) => f.endsWith('.jsonl')).sort().map((f) => join(helpers, f)) : [];
  return [transcript, ...more].map((f) => readFileSync(f, 'utf8'));
}

const keysIn = (text) => new Set(text.match(ITEM) ?? []);
/** Whether a shell command speaks to the hub: it names the hub's host, its saved login, or one of its tools, or runs the hub's own command. A folder named for the hub says nothing. */
const speaks = (command, host) => command.includes(host) || command.includes('vantage/hub.json') || /\bvantage_[a-z]/.test(command) || /(^|[\s;&|(`'"])vantage\s+[a-z]/.test(command);
const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((b) => (typeof b === 'string' ? b : (b?.text ?? (b?.content ? textOf(b.content) : '')))).join('\n') : '');

/**
 * One session as its transcripts tell it, the session's own first: when it
 * started and ended, the first line its person asked, its folder, each call
 * it made to a hub (when it went out, when its answer came back, the items
 * the call and its answer name, and whether a shell made it), and whether
 * an answer came from this hub. A shell call that names an item is kept
 * too, though nothing in it speaks to a hub: it may run a script that
 * does. A line copied in from another session is that session's, and
 * tells nothing here.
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
      const of = l ? l.sessionId : /"sessionId":"([^"]+)"/.exec(raw)?.[1];
      if (of && of !== run) continue;
      // A fork carries the lines of the session it left, under its own id.
      const left = l ? l.forkedFrom?.sessionId : /"forkedFrom":\{"sessionId":"([^"]+)"/.exec(raw)?.[1];
      if (left && left !== run) continue;
      if (i === 0) {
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
          const shell = name === 'Bash';
          const hub = shell ? speaks(String(b.input?.command ?? ''), host) : /vantage/i.test(name);
          const keys = hub || shell ? keysIn(input) : undefined;
          if (hub || keys?.size) calls.set(b.id, { from: t, to: t + OPEN_MS, keys, shell, speaks: hub });
        } else if (b?.type === 'tool_result' && calls.has(b.tool_use_id)) {
          const call = calls.get(b.tool_use_id);
          const answer = textOf(b.content);
          call.to = t;
          if (!call.speaks) continue;
          for (const k of keysIn(answer)) call.keys.add(k);
          if (answer.includes(origin)) spoke = true;
        }
      }
    }
  });
  return { run, title, started, ended, dir, spoke, calls: [...calls.values()] };
}

/**
 * Which session made each event, and so which pieces are whose. An event
 * is a session's when that session's call was in flight as the hub wrote
 * it: the one such call that names the event's item, by the key it held
 * then or another that still finds it, or, for a run of
 * unnamed calls, the only call to the hub in flight, since a bulk call
 * names no item. The hub says how each event reached it: one that came
 * outside MCP was a shell call's, so a tool call in flight is no evidence
 * alone that its session made it. A run
 * the hub named for a connection was one session's: it goes whole to the
 * session whose calls name more of its events than any other's. A run
 * that held many sessions' calls goes by stretches, and a stretch ends at
 * an event nobody, or more than one session, could have made.
 * @param {readonly ReturnType<typeof readSession>[]} sessions
 * @param {readonly { id: string, whole: boolean }[]} parts
 * @param {readonly { part: string, position: number, at: string, key: string, was?: string, surface?: string }[]} events
 * @param {Readonly<Record<string, readonly string[]>>} [held] each other key that still finds an item, by its key now
 */
export function place(sessions, parts, events, held = {}) {
  const flying = new Map();
  for (const s of sessions)
    for (const c of s.calls) {
      const call = { run: s.run, from: c.from - SLACK_MS, to: c.to + SLACK_MS, keys: c.keys, shell: c.shell === true, speaks: c.speaks !== false };
      for (let m = Math.floor(call.from / MINUTE); m <= Math.floor(call.to / MINUTE); m += 1) (flying.get(m) ?? flying.set(m, []).get(m)).push(call);
    }
  let named = 0;
  let alone = 0;
  const whose = (e, unnamed) => {
    const t = Date.parse(e.at);
    const tool = e.surface === 'mcp';
    const by = new Set();
    const any = new Set();
    for (const c of flying.get(Math.floor(t / MINUTE)) ?? []) {
      if (t < c.from || t > c.to) continue;
      if (c.speaks && (tool || c.shell || e.surface === undefined)) any.add(c.run);
      if (c.keys.has(e.was ?? e.key) || held[e.key]?.some((k) => c.keys.has(k))) by.add(c.run);
    }
    if (by.size === 1) return { run: [...by][0], named: true };
    return unnamed && !by.size && any.size === 1 ? { run: [...any][0], named: false } : undefined;
  };
  const pieces = new Map();
  const give = (run, piece) => (pieces.get(run) ?? pieces.set(run, []).get(run)).push(piece);
  const left = [];
  let placed = 0;
  for (const part of parts) {
    const mine = events.filter((e) => e.part === part.id).sort((a, b) => a.position - b.position);
    if (!mine.length) continue;
    const owners = mine.map((e) => whose(e, !part.whole));
    if (part.whole) {
      const tally = new Map();
      for (const o of owners) if (o) tally.set(o.run, (tally.get(o.run) ?? 0) + 1);
      const ranked = [...tally].sort((a, b) => b[1] - a[1]);
      const top = ranked[0] && ranked[0][1] > (ranked[1]?.[1] ?? 0) ? ranked[0][0] : undefined;
      if (top) {
        give(top, { part: part.id });
        placed += mine.length;
        named += mine.length;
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
      if (open && open.run !== o.run) close();
      open = open ? { ...open, last: e.position } : { run: o.run, first: e.position, last: e.position };
      placed += 1;
      if (o.named) named += 1;
      else alone += 1;
    });
    close();
    if (lost) left.push({ part: part.id, events: lost, from: mine[0].at, to: mine[mine.length - 1].at });
  }
  return { pieces, placed, named, alone, left };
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
  const held = {};
  for (let after = 0; after !== undefined; ) {
    const page = await api(`/past-sessions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&after=${after}`);
    if (!parts.length) parts.push(...page.parts);
    events.push(...page.events);
    Object.assign(held, page.held);
    after = page.next;
  }
  const placed = place(ours, parts, events, held);
  const wholes = new Set(parts.filter((p) => p.whole).map((p) => p.id));
  log(`${events.length} events wait in ${parts.length} runs the hub named; ${placed.placed} are placed: ${placed.named} by a call that names their item, ${placed.alone} by the only call in flight.`);
  const [whole, lumps] = [placed.left.filter((l) => wholes.has(l.part)), placed.left.filter((l) => !wholes.has(l.part))];
  if (whole.length) log(`  not placed: ${whole.reduce((n, l) => n + l.events, 0)} events of ${whole.length} connections: no one session's calls name more of their items than another's.`);
  for (const l of lumps) log(`  not placed: ${l.events} events of ${l.part}, ${l.from} to ${l.to}: no one session's hub call was in flight.`);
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
