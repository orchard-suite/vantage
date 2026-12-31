/**
 * One run (VAN-5017, VAN-3074), as the app draws it: what it was handed,
 * its steps folded to one line each, what it changed, and its proof, with
 * the run's Floor card for the acts that are open on it. It reads the same
 * answer `runs/<run>` gives an agent (tracking/runs.ts).
 */
import { toWho, type Who } from '../auth/address.ts';
import type { RunWhole } from '../tracking/runs.ts';
import type { FloorRun, FloorStop } from '../floor/read.ts';
import type { Links } from '../text/links.ts';
import { eventWhat } from '../tracking/event-text.ts';
import { whenText } from '../day.ts';
import { tookText } from '../tracking/took.ts';
import { agentShort, jobName, SANDBOX, type AgentShown } from '../auth/agent-shown.ts';
import { agentName, money, runHref, runStatus, shortWhen } from '../floor/words.ts';
import { hubNamed } from '../auth/principal.ts';
import type { PickUp } from '../floor/pick-up.ts';
import type { Reply } from '../floor/reply.ts';
import type { RunAsks } from '../floor/run-ask.ts';
import type { AskCard } from '../tracking/questions.ts';
import type { DeskRun } from '../desk/acts.ts';
import { stateWord } from './desk-model.ts';
import { ended, runStand } from '../jobs/run-state.ts';

/** Where the run's session stood in git when it last beat. */
export interface RunPlace {
  readonly repository?: string;
  readonly branch?: string;
  readonly commit?: string;
  readonly uncommitted?: number;
}

export interface RunInput {
  readonly whole: RunWhole;
  /** The run as the Floor reads it, when the reader may see it there. */
  readonly floor: FloorRun | undefined;
  readonly agentId: string | null;
  /** The agent it was, as a page draws it. */
  readonly shown: AgentShown;
  readonly links: Links;
  readonly place: RunPlace | null;
  readonly reader: string;
  /** The address that reads its steps after the last one shown. */
  readonly more?: string;
  /** The job fire it ran for, when an install fired it. */
  readonly job?: DeskRun;
  /** Whether the reader can send it back to the work it left. */
  readonly pickUp?: PickUp | null;
  /** The questions it waits on that the reader answers. */
  readonly asks?: readonly AskCard[];
  /** What it asks its reader in the app it runs in. */
  readonly inApp?: RunAsks | null;
  /** Whether the reader can write to it, when it stopped with work in its hands and asked nothing. */
  readonly reply?: Reply | null;
}

/** A key as a chip: where it leads and its title on hover, when the reader may open it. */
export interface RunKey {
  readonly k: string;
  readonly href?: string;
  readonly title?: string;
}

export interface RunView {
  readonly title: string;
  readonly agent: { readonly name: string; readonly shown: AgentShown; readonly href?: string; readonly live: boolean };
  readonly sub: string;
  /** The items it worked, the one it holds first: both of two, else one and how many more. */
  readonly on: readonly RunKey[];
  readonly onMore: number;
  readonly started: string;
  readonly status: { readonly text: string; readonly tone: 'ok' | 'wait' | 'quiet' };
  readonly took: string;
  readonly total: number;
  readonly spend: string | null;
  readonly handout: { readonly by: string; readonly words: string; readonly items: readonly RunKey[]; readonly query?: string } | null;
  /** Each step with its place among all of the run's, from 1. */
  readonly steps: readonly { readonly n: number; readonly key: RunKey; readonly what: string; readonly at: string }[];
  readonly more?: string;
  /** The run's first steps, when this page starts later. */
  readonly firstSteps: string | null;
  /** The run's last steps, when this page stops before them. */
  readonly lastSteps: string | null;
  /** The run. */
  readonly run: string;
  /** The questions it waits on that the reader answers: first on its page, each a card. */
  readonly asks: readonly AskCard[];
  /** What it asks its reader in the app it runs in: the same question that is open there. */
  readonly inApp: RunAsks | null;
  /** Its reader writes to it here, or reads why not, when it stopped with work in its hands and asked nothing. */
  readonly reply: Reply | null;
  /** How it ended, when it let go of work before it finished: first on its page. */
  readonly ended: RunEnded | null;
  /** The hub gathered these calls because they named no session: not one conversation. */
  readonly loose: boolean;
  readonly items: readonly { readonly key: RunKey; readonly title: string; readonly stands: string; readonly releases: readonly string[] }[];
  readonly filed: readonly RunKey[];
  readonly summaries: readonly { readonly key: RunKey; readonly text: string }[];
  readonly proofs: readonly { readonly key: RunKey; readonly proof: string }[];
  readonly facts: { readonly id: string; readonly person: Who | null; readonly client: string | null; readonly window: string; readonly where: string | null };
  readonly before: string | null;
  readonly after: string | null;
  /** Its Floor card, while it has not finished. */
  readonly floor: FloorRun | null;
  readonly reader: string;
  /** What a job's run did, when an install fired it (VAN-3082). */
  readonly job: JobRunView | null;
}

/** How a run that let go of work ended, what it finished, and what each item it left needs next. */
export interface RunEnded {
  /** How it ended, in one sentence. */
  readonly how: string;
  /** It went on working other items after that, until then. */
  readonly wentOn: string | null;
  readonly left: readonly { readonly key: RunKey; readonly title: string; readonly stands: string; readonly next: string | null }[];
  /** What became of every item it worked, in one sentence whose numbers add up. */
  readonly counts: string;
  /** Whether its person can send this same conversation back to the work it left, and why not. */
  readonly pickUp: PickUp | null;
  /** The run, for Ask Sprout and Pick it back up. */
  readonly run: string;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Every item a run worked, split so the parts add up: done, left unfinished when it stopped, dropped, and still open some other way. */
export function countsOf(items: readonly { readonly key: string; readonly class: string }[], left: ReadonlySet<string>): string {
  if (!items.length) return 'It worked on no item.';
  const done = items.filter((i) => i.class === 'done').length;
  const dropped = items.filter((i) => i.class === 'parked').length;
  const held = items.filter((i) => i.class !== 'done' && i.class !== 'parked' && left.has(i.key)).length;
  const open = items.length - done - dropped - held;
  const parts = [done ? `${done} ${done === 1 ? 'is' : 'are'} done` : 'none is done', ...(held ? [`${held} it left unfinished ${held === 1 ? 'is' : 'are'} below`] : []), ...(dropped ? [`${dropped} ${dropped === 1 ? 'was' : 'were'} dropped`] : []), ...(open ? [`${open} more ${open === 1 ? 'is' : 'are'} still open`] : [])];
  const said = parts.length > 1 ? `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}` : parts[0];
  return `It worked on ${plural(items.length, 'item')}: ${said}.`;
}

/** The sentence that says how a run let go of an item. */
function endedHow(how: FloorStop['how'], key: string, at: string, by: string | undefined): string {
  const when = shortWhen(at);
  if (how === 'stopped') return `${by ?? 'A person'} stopped it at ${when}, while it worked on ${key}.`;
  if (how === 'exited') return `Its session closed at ${when} while it still held ${key}, before it finished.`;
  if (how === 'lost') return `It stopped answering at ${when} while it held ${key}. It picks up again if it comes back.`;
  if (how === 'rested') return `Its turn ended at ${when}, before ${key} was done.`;
  if (how === 'restarted') return `Its machine started again at ${when}, while it worked on ${key}.`;
  return `It stopped checking in while it held ${key}, so the hub let go of ${key} for it at ${when}.`;
}

/** How a stopped run ended, from its Floor card and what it worked. */
function endedOf(f: FloorRun, r: RunWhole, key: (k: string) => RunKey, pickUp: PickUp | null): RunEnded | null {
  const s = f.stop;
  if (f.state !== 'stopped' || !s) return null;
  const lead = f.left[0];
  const later = Date.parse(f.heard) - Date.parse(s.at) > 60_000;
  return {
    how: endedHow(s.how, lead?.key ?? f.item?.key ?? 'its item', s.at, s.by),
    wentOn: later ? `It kept working on other items after that, until ${shortWhen(f.heard)}.` : null,
    left: f.left.map((l) => ({ key: key(l.key), title: l.title, stands: l.state.charAt(0).toUpperCase() + l.state.slice(1), next: l.next })),
    counts: countsOf(r.items, new Set(f.left.map((l) => l.key))),
    pickUp,
    run: r.id,
  };
}

/** A job's run as its page shows it: where it stands and why, when, what it cost and made, and where its runtime keeps it. */
export interface JobRunView {
  readonly template: string;
  readonly status: { readonly text: string; readonly tone: string };
  readonly why: string | null;
  readonly summary: string | null;
  readonly times: readonly { readonly label: string; readonly at: string }[];
  readonly cost: string | null;
  readonly made: readonly { readonly title: string; readonly href: string }[];
  readonly moved: number;
  readonly undone: number;
  readonly report: string | null;
  readonly runtime: string | null;
  readonly log: string | null;
}

/** A job's run as its page shows it. */
export function jobRunView(j: DeskRun): JobRunView {
  const w = stateWord(j.state);
  const t = j.runtime;
  const times = [
    { label: 'Fired', at: j.at.toISOString() },
    ...(t?.started ? [{ label: 'Started', at: t.started }] : []),
    ...(t?.ended ? [{ label: 'Ended', at: t.ended }] : []),
  ];
  return {
    template: j.template,
    status: { text: w.word, tone: w.tone },
    why: j.why,
    summary: t?.summary ?? null,
    times,
    cost: t?.cost != null ? money(t.cost, 'USD') : null,
    made: j.made.map((m) => ({ title: m.title, href: m.href })),
    moved: j.moved,
    undone: j.undone,
    report: j.report,
    runtime: t?.url ?? null,
    log: t?.log ?? null,
  };
}

/** The page of a job's run the hub never saw at work: its job's facts, and no steps. */
export function jobOnlyView(j: DeskRun, reader: string): RunView {
  const job = jobRunView(j);
  const t = j.runtime;
  const end = t?.ended ?? (ended(runStand(j.state)) ? null : new Date().toISOString());
  const from = t?.started ?? j.at.toISOString();
  return {
    title: j.space ? `${j.template} in ${j.space}` : j.template,
    agent: { name: j.template, shown: { label: j.template, job: jobName(j.template), place: { on: 'server', text: SANDBOX } }, live: false },
    sub: `Work by the job ${j.template}${j.space ? ` for ${j.space}` : ''}`,
    on: [],
    onMore: 0,
    started: whenText(j.at.toISOString()),
    status: { text: job.status.text, tone: job.status.tone === 'ok' || job.status.tone === 'info' ? 'ok' : job.status.tone === 'warn' ? 'wait' : 'quiet' },
    took: end ? tookText(Math.max(0, Date.parse(end) - Date.parse(from))) : '',
    total: 0,
    spend: job.cost,
    handout: null,
    steps: [],
    firstSteps: null,
    lastSteps: null,
    run: j.run,
    asks: [],
    inApp: null,
    reply: null,
    ended: null,
    loose: false,
    items: [],
    filed: [],
    summaries: [],
    proofs: [],
    facts: { id: j.run.slice(-12), person: null, client: null, window: `${shortWhen(from)} to ${end ? shortWhen(end) : 'now'}`, where: null },
    before: null,
    after: null,
    floor: null,
    reader,
    job,
  };
}

export function runView(v: RunInput): RunView {
  const r = v.whole;
  const f = v.floor;
  const name = agentName({ name: r.agent ?? 'an agent', host: r.machine });
  const key = (k: string): RunKey => {
    const l = v.links.get(k);
    return l ? { k, href: l.url, title: l.title } : { k };
  };
  const st = f ? runStatus(f, v.reader) : { text: 'finished', tone: 'quiet' as const };
  const p = v.place;
  const h = r.handout;
  const loose = hubNamed(r.id);
  // An agent at work is named by the item it holds now; one that ended, by the first it worked.
  const holds = f?.state === 'working' ? f.item : null;
  const worked = holds ? [holds, ...r.items.filter((i) => i.key !== holds.key)] : r.items;
  const named = worked.length > 2 ? 1 : 2;
  const shownTo = r.first + r.events.length - 1;
  return {
    title: h?.name ?? (loose ? `Calls ${agentShort(v.shown)} made outside a session` : (worked[0]?.title ?? r.name)),
    agent: { name, shown: v.shown, ...(v.agentId ? { href: `/agents/${encodeURIComponent(v.agentId)}` } : {}), live: !!f?.live },
    sub: v.shown.job ? `Work by ${v.shown.job}` : `Work by ${agentShort(v.shown)} for ${f?.person.id === v.reader ? 'you' : (f?.person.name ?? r.person)}`,
    on: worked.slice(0, named).map((i) => key(i.key)),
    onMore: Math.max(0, worked.length - named),
    started: whenText(r.started),
    status: loose ? { text: 'No session', tone: 'quiet' } : { text: st.text.charAt(0).toUpperCase() + st.text.slice(1), tone: st.tone },
    // Calls that named no session span days and many jobs: how long they span says nothing.
    took: loose ? '' : tookText(Math.max(0, Date.parse(f?.state === 'working' ? new Date().toISOString() : r.last) - Date.parse(r.started))),
    total: r.total,
    spend: f?.spend ? money(f.spend.amount, f.spend.currency) : null,
    handout: h ? { by: `by ${h.byName}, ${whenText(h.at)}${h.from ? `, from run ${h.from}` : ''}`, words: h.words, items: (h.items ?? []).map(key), ...(h.query ? { query: h.query } : {}) } : null,
    steps: r.events.map((e, i) => ({ n: r.first + i, key: key(e.key), what: eventWhat(e.data, e.renewals), at: e.at })),
    ...(v.more ? { more: v.more } : {}),
    firstSteps: r.first > 1 ? runHref(r.id) : null,
    lastSteps: shownTo < r.total ? `${runHref(r.id)}?steps=last` : null,
    run: r.id,
    asks: v.asks ?? [],
    inApp: v.inApp ?? null,
    reply: v.reply ?? null,
    ended: f ? endedOf(f, r, key, v.pickUp ?? null) : null,
    loose,
    items: r.items.map((i) => ({ key: key(i.key), title: i.title, stands: i.tookMs !== null ? `shipped in ${tookText(i.tookMs)}` : `not shipped, ${i.state}`, releases: i.releases })),
    filed: r.filed.map((x) => key(x.key)),
    summaries: r.items.flatMap((i) => (i.summary ? [{ key: key(i.key), text: i.summary.split('\n')[0]!.slice(0, 300) }] : [])),
    proofs: r.items.flatMap((i) => i.proof.map((proof) => ({ key: key(i.key), proof }))),
    facts: {
      id: r.id.slice(0, 12),
      person: toWho(r.person),
      client: r.client,
      window: `${shortWhen(r.started)} to ${shortWhen(r.last)}`,
      where: p && (p.repository || p.branch) ? [p.repository, p.branch ? `branch ${p.branch}` : '', p.commit ? `at ${p.commit.slice(0, 9)}` : '', p.uncommitted ? `${p.uncommitted} files not committed` : ''].filter(Boolean).join(', ') : null,
    },
    before: r.before ? `/runs/${encodeURIComponent(r.before.id)}` : null,
    after: r.after ? `/runs/${encodeURIComponent(r.after.id)}` : null,
    floor: f && f.state !== 'finished' ? f : null,
    reader: v.reader,
    job: v.job ? jobRunView(v.job) : null,
  };
}
