/**
 * Jira-shaped projects for the scale bench (VAN-3077), made up from a
 * seed so every run writes the same hub: live projects a mirror keeps,
 * and closed projects copied once and archived. Each ticket has the
 * fields, states, parent, links, comments, and attachments a real Jira
 * project carries, in the shape every tracker reader hands the hub
 * (`Ticket`). Project sizes are skewed the way real ones are: a few large,
 * many small. Attachment sizes are spread so their total is what the plan
 * asks for, and each file's bytes are its own, so a store that keys by
 * content keeps every one.
 */
import type { Ticket } from '../../../packages/connectors/src/trackers/ticket.ts';

export interface Plan {
  readonly seed: number;
  readonly live: { readonly projects: number; readonly tickets: number };
  readonly archived: { readonly projects: number; readonly tickets: number };
  readonly comments: number;
  /** Attachments per ticket, on average, and their total bytes. */
  readonly filesPerTicket: number;
  readonly fileBytes: number;
  readonly people: number;
  /** The key prefixes and the name its projects take, so two plans load into one hub side by side. */
  readonly names: { readonly live: string; readonly archived: string; readonly title: string };
}

/** The estate after its move off Jira: about 51,000 live and 32,000 archived items, 165,000 comments, and 50 GB of files. */
export const MOVE: Plan = { seed: 7, live: { projects: 40, tickets: 51_000 }, archived: { projects: 120, tickets: 32_000 }, comments: 165_000, filesPerTicket: 0.75, fileBytes: 50 * 1024 ** 3, people: 200, names: { live: 'LV', archived: 'AR', title: 'Jira' } };

export interface Project {
  readonly key: string;
  readonly name: string;
  readonly archived: boolean;
  readonly tickets: number;
}

/** A ticket's attachment with the size its bytes will have; `seed` makes its bytes. */
export interface FileSpec {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly contentType: string;
  readonly seed: number;
}

export interface GenTicket extends Ticket {
  readonly files: readonly FileSpec[];
}

/** A small, fast, seeded generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A vocabulary the size real tickets use: a few hundred common work words,
 * then thousands of made-up terms (names of systems, screens, customers),
 * drawn so a few words are everywhere and most are rare, as in real text.
 */
const COMMON = 'cache export import ledger invoice report sync queue retry token login checkout price order refund search index upload schedule webhook audit backup restore migrate render deploy pipeline alert metric dashboard tenant billing quota timeout memory latency mobile banner form field filter sort page grid layout theme font locale timezone email notice reminder approval review comment thread mention badge avatar profile settings role permission team project milestone release hotfix flaky test build lint coverage'.split(' ');
const SYLLABLES = 'ka lo mi ne ru sa ti vo xe zu ba de fi go hu ja ke li mo nu pa qe ri so tu va we yi za'.split(' ');
const TERMS = Array.from({ length: 4000 }, (_, i) => `${SYLLABLES[i % 30]}${SYLLABLES[Math.floor(i / 30) % 30]}${SYLLABLES[Math.floor(i / 900) % 30]}`);
const WORDS = [...COMMON, ...TERMS];
const STATES = [
  { status: 'To Do', weight: 0.18 },
  { status: 'In Progress', weight: 0.08 },
  { status: 'In Review', weight: 0.04 },
  { status: 'Done', weight: 0.62 },
  { status: "Won't Do", weight: 0.08 },
] as const;
const TYPES = [
  { type: 'Story', weight: 0.45 },
  { type: 'Bug', weight: 0.25 },
  { type: 'Task', weight: 0.2 },
  { type: 'Epic', weight: 0.04 },
  { type: 'Sub-task', weight: 0.06 },
] as const;
const PRIORITIES = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];
const FILE_TYPES = [
  { ext: 'png', type: 'image/png', weight: 0.55 },
  { ext: 'pdf', type: 'application/pdf', weight: 0.15 },
  { ext: 'xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', weight: 0.1 },
  { ext: 'log', type: 'text/plain', weight: 0.1 },
  { ext: 'mp4', type: 'video/mp4', weight: 0.1 },
] as const;

const pick = <T extends { weight: number }>(r: () => number, xs: readonly T[]): T => {
  let x = r();
  for (const v of xs) if ((x -= v.weight) <= 0) return v;
  return xs[xs.length - 1]!;
};
// The square skews the draw toward the front of the list: common words often, each made-up term rarely.
const words = (r: () => number, n: number): string => Array.from({ length: n }, () => WORDS[Math.floor(r() ** 2 * WORDS.length)]!).join(' ');
const sentence = (r: () => number, n: number): string => {
  const w = words(r, n);
  return `${w[0]!.toUpperCase()}${w.slice(1)}.`;
};
const paragraph = (r: () => number, chars: number): string => {
  const out: string[] = [];
  let n = 0;
  while (n < chars) {
    const s = sentence(r, 6 + Math.floor(r() * 10));
    out.push(s);
    n += s.length + 1;
  }
  return out.join(' ');
};
/** A count around `mean`, geometric, so most are near it and a few are large. */
const around = (r: () => number, mean: number): number => (mean <= 0 ? 0 : Math.floor(Math.log(1 - r()) / Math.log(1 - 1 / (mean + 1))));

/** Splits `total` over `n` parts with a skew: a few large, many small (Zipf with exponent 1). */
export function skewed(total: number, n: number): number[] {
  if (n <= 0) return [];
  const w = Array.from({ length: n }, (_, i) => 1 / (i + 1));
  const sum = w.reduce((a, b) => a + b, 0);
  const parts = w.map((x) => Math.max(1, Math.floor((x / sum) * total)));
  parts[0]! += total - parts.reduce((a, b) => a + b, 0);
  return parts;
}

export function projects(plan: Plan): Project[] {
  const n = plan.names;
  const live = skewed(plan.live.tickets, plan.live.projects).map((tickets, i) => ({ key: `${n.live}${String(i + 1).padStart(3, '0')}`, name: `${n.title} live project ${i + 1}`, archived: false, tickets }));
  const archived = skewed(plan.archived.tickets, plan.archived.projects).map((tickets, i) => ({ key: `${n.archived}${String(i + 1).padStart(3, '0')}`, name: `${n.title} closed project ${i + 1}`, archived: true, tickets }));
  return [...live, ...archived];
}

export const personOf = (i: number): string => `person-${String(i).padStart(3, '0')}@example.com`;

/** Each ticket of one project, in key order. The plan's totals spread over every project by its share of tickets. */
export function* tickets(plan: Plan, project: Project, site = 'https://tracker.example.com'): Generator<GenTicket> {
  const r = rng(plan.seed * 1_000_003 + [...project.key].reduce((h, c) => h * 31 + c.charCodeAt(0), 7));
  const all = plan.live.tickets + plan.archived.tickets;
  const commentsPer = plan.comments / all;
  const meanFile = plan.fileBytes / (all * plan.filesPerTicket);
  const epics: string[] = [];
  const recent: string[] = [];
  const start = Date.parse('2023-01-02T09:00:00Z');
  const span = (project.archived ? 2 : 3) * 365 * 86_400_000;
  for (let n = 1; n <= project.tickets; n++) {
    const key = `${project.key}-${n}`;
    const type = n % 25 === 1 ? 'Epic' : pick(r, TYPES).type;
    const created = start + Math.floor((n / project.tickets) * span * (0.9 + r() * 0.1));
    const state = project.archived ? (r() < 0.9 ? 'Done' : "Won't Do") : pick(r, STATES).status;
    const closed = state === 'Done' || state === "Won't Do";
    const updated = created + Math.floor(r() * 40 * 86_400_000);
    const person = (): { email: string; name: string } => {
      const i = 1 + Math.floor(r() ** 2 * plan.people);
      return { email: personOf(i), name: `Person ${i}` };
    };
    const links: Ticket['links'][number][] = [];
    if (type !== 'Epic' && epics.length && r() < 0.6) links.push({ type: 'subtask-of', key: epics[Math.floor(r() * Math.min(epics.length, 4)) + Math.max(0, epics.length - 4)]! });
    if (recent.length && r() < 0.15) links.push({ type: r() < 0.5 ? 'depends-on' : 'relates', key: recent[Math.floor(r() * recent.length)]! });
    const comments = Array.from({ length: around(r, commentsPer) }, (_, i) => ({ id: `${key}-c${i + 1}`, author: person(), at: new Date(created + Math.floor(r() * 30 * 86_400_000)).toISOString(), text: paragraph(r, 40 + Math.floor(r() * 500)) }));
    const files: FileSpec[] = [];
    const fileCount = r() < plan.filesPerTicket / 1.6 ? 1 + around(r, 0.6) : 0;
    for (let f = 0; f < fileCount; f++) {
      const ft = pick(r, FILE_TYPES);
      // Log-normal around the mean the plan needs, capped at 100 MB the way a tracker caps uploads.
      const size = Math.max(512, Math.min(100 * 1024 ** 2, Math.round(meanFile * Math.exp((r() + r() + r() - 1.5) * 1.6) / 1.55)));
      files.push({ id: `${key}-a${f + 1}`, name: `${words(r, 2).replace(' ', '-')}.${ft.ext}`, size, contentType: ft.type, seed: Math.floor(r() * 2 ** 31) });
    }
    const assignee = r() < 0.85 ? person() : undefined;
    yield {
      key,
      url: `${site}/browse/${key}`,
      title: sentence(r, 4 + Math.floor(r() * 6)).slice(0, -1),
      body: paragraph(r, 120 + Math.floor(r() * 1400)),
      created: new Date(created).toISOString(),
      updated: new Date(Math.max(updated, created)).toISOString(),
      ...(closed ? { resolved: new Date(updated).toISOString() } : {}),
      reporter: person(),
      fields: {
        Status: { type: 'choice', values: [state] },
        'Issue Type': { type: 'choice', values: [type] },
        Priority: { type: 'choice', values: [PRIORITIES[Math.floor(r() * PRIORITIES.length)]!] },
        ...(assignee ? { Assignee: { type: 'people', people: [assignee] } } : {}),
        ...(r() < 0.4 ? { Labels: { type: 'choice', values: [WORDS[Math.floor(r() * WORDS.length)]!] } } : {}),
      },
      links,
      comments,
      attachments: files.map((f) => ({ id: f.id, name: f.name, url: `${site}/secure/attachment/${f.id}/${f.name}`, size: f.size, contentType: f.contentType })),
      files,
    };
    if (type === 'Epic') epics.push(key);
    recent.push(key);
    if (recent.length > 50) recent.shift();
  }
}

/** The bytes of one generated attachment: a header that names it, then bytes drawn from its own seed, so no two files share a hash. */
export function fileBytes(f: FileSpec, pool: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(f.size);
  const head = new TextEncoder().encode(`${f.id}\n`);
  out.set(head.subarray(0, Math.min(head.length, f.size)));
  const r = rng(f.seed);
  for (let at = head.length; at < f.size; ) {
    const from = Math.floor(r() * (pool.length - 65_536));
    const n = Math.min(65_536, f.size - at);
    out.set(pool.subarray(from, from + n), at);
    at += n;
  }
  return out;
}
