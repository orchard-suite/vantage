/**
 * The secret guard on every text a source brings in (VANW-909). The hub must
 * never become a second store of a secret another system leaked: a ticket
 * note that quotes a token, a fact that holds a connection string. Each text
 * passes four shapes: a token with a known prefix or a private key block, the
 * password in an address, a value a label names as secret (`password: ...`,
 * `AccountKey=...`), and a long run of letters and digits as random as a
 * generated key. What an app sends for a person passes it
 * too (VANW-1435). What matches is replaced by MASK, which matches nothing,
 * so masking twice changes nothing. Every shape has a longest gap it looks
 * across, so a text made to be slow to read is not.
 */
import type { Batch } from './batch.ts';
import type { TrackerSetup } from './trackers/setup.ts';
import type { Ticket } from './trackers/ticket.ts';
import type { Wiki, WikiPage } from './wiki/page.ts';

export const MASK = '[masked secret]';

/** The lines of a private key after its first: a header, or a run of base64, each on a line of its own or after a written `\n`. */
const KEY_LINES = String.raw`(?:(?:\s|\\[nr])*(?:(?:Proc-Type|DEK-Info):[^\n]*|[A-Za-z0-9+/=]{16,}))`;

/** A token with a prefix its issuer gives every one, or a private key block, each by what a person calls it. */
const PREFIXED: readonly (readonly [string, RegExp])[] = [
  ['a private key', new RegExp(String.raw`-----BEGIN [A-Z ]*PRIVATE KEY-----(?:[\s\S]{0,10000}?-----END [A-Z ]*PRIVATE KEY-----|${KEY_LINES}+)`, 'g')],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ['a GitLab token', /\bgl(?:pat|ptt|rt|dt)-[A-Za-z0-9_-]{20,}/g],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['an AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['an API key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g],
  ['a Stripe key', /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ['an Atlassian token', /\bATATT[A-Za-z0-9_=-]{20,}/g],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}/g],
  ['a signed token', /\beyJ[A-Za-z0-9_-]{10,4000}\.eyJ[A-Za-z0-9_-]{10,4000}\.[A-Za-z0-9_-]{10,}/g],
];

/** A private key's first line and all that follows it: in what a person sent, a key cut short is still a key. */
const KEY_START = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*/g;

/** The name and password an address carries before its host. */
const IN_ADDRESS = /(\b[a-z][a-z0-9+.-]{0,20}:\/\/)([^\s/:@"'<>]{1,200}:([^\s/@"'<>]{3,}))(?=@)/gi;

const LABELS = String.raw`password|passwd|pwd|passphrase|secret|client[ _-]?secret|consumer[ _-]?(?:key|secret)|api[ _-]?(?:key|token|secret)|access[ _-]?(?:key|token)|secret[ _-]?key|auth[ _-]?token|bearer|token|license[ _-]?key|private[ _-]?key|shared[ _-]?(?:access[ _-]?)?key|account[ _-]?key|connection[ _-]?string`;

/** A value a label says is secret: the label stays, the value goes. A value ends where a link's words end, so a link keeps its address. */
const LABELLED = new RegExp(String.raw`(\b(${LABELS})s?\b["']?\s{0,20}(?:[:=]|=>|\bis\b)?\s{0,20}["']?)((?:(?!\]\()[^\s"'<>,;]){8,})`, 'gi');

/** The same in what a person sent: any eight characters set to a label, however plain, and a label inside a longer name (`DB_PASSWORD=`). */
const SET = new RegExp(String.raw`((${LABELS})s?["']?\s{0,20}(?:=>|[:=])\s{0,20}["']?)([^\s"']{8,})`, 'gi');

/** What a person calls the value a label names. */
const NAMED: readonly (readonly [RegExp, string])[] = [
  [/^pass|^pwd/, 'a password'],
  [/^api/, 'an API key'],
  [/token$|^bearer/, 'a token'],
  [/^accountkey/, 'a storage account key'],
  [/^shared/, 'a shared access key'],
  [/^access/, 'an access key'],
  [/^connection/, 'a connection string'],
  [/^private/, 'a private key'],
  [/^license/, 'a license key'],
];
const nameOf = (label: string): string => {
  const plain = label.toLowerCase().replace(/[ _-]/g, '');
  return NAMED.find(([re]) => re.test(plain))?.[1] ?? 'a secret';
};

/** A run as long and as random as a generated key; a slash ends it, so a path or a resource id is never one. */
const RANDOM = /[A-Za-z0-9+=_-]{32,}/g;

function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) h -= (n / s.length) * Math.log2(n / s.length);
  return h;
}

function looksRandom(s: string): boolean {
  if (/^[0-9a-f-]+$/i.test(s)) return false; // a hash or an id in hex
  const digits = s.replace(/[^0-9]/g, '').length;
  return /[a-z]/.test(s) && /[A-Z]/.test(s) && digits >= 2 && entropy(s) >= 4.3;
}

/** A labelled value that is a pointer, not a secret: a reference to a vault or a variable, a link, or a value already hidden. */
function isPointer(v: string): boolean {
  return /^(?:https?:\/\/|\$|\{|<|\*{3}|x{4}|\.{3})/i.test(v) || v.includes(MASK.slice(1, -1));
}

/** A value drawn as dots or stars, as a form shows a password it hides. */
const isDrawnOver = (v: string): boolean => new Set(v).size <= 2;

/** A password in an example address, which names what goes there. */
const isExample = (v: string): boolean => isPointer(v) || /^(?:pass|password|pwd|secret|token)$/i.test(v);

export interface Masked {
  readonly text: string;
  /** How many values it masked. */
  readonly count: number;
  /** What each kind of value it masked is called, such as `a GitHub token`; never the value. */
  readonly kinds: readonly string[];
}

export interface MaskOptions {
  /**
   * The text came from a person outside, in a form or a file, so nobody has
   * read it: a plain word set to `password=` is masked too, and a private
   * key cut short goes with all that follows it. What a source copies is
   * masked where the hub keeps it, so it is held to the closer shapes.
   */
  readonly outside?: boolean;
  /** Leaves a long random run alone, for words read out of a picture, where such a run is as often an address or a misread line. */
  readonly known?: boolean;
}

/** Masks every value in a text shaped like a secret. */
export function maskSecrets(text: string, opts: MaskOptions = {}): Masked {
  if (!text) return { text, count: 0, kinds: [] };
  let count = 0;
  const kinds = new Set<string>();
  const cut = (kind: string): string => {
    count++;
    kinds.add(kind);
    return MASK;
  };
  let out = text;
  for (const [kind, shape] of PREFIXED) out = out.replace(shape, () => cut(kind));
  if (opts.outside) out = out.replace(KEY_START, () => cut('a private key'));
  out = out.replace(IN_ADDRESS, (all, scheme: string, _both: string, password: string) => (!opts.outside && isExample(password) ? all : `${scheme}${cut('a password in an address')}`));
  // A mask's own words are no label: the text between masks is read alone, so `secret]` never masks what follows it.
  out = out
    .split(MASK)
    .map((part) =>
      part.replace(LABELLED, (all, before: string, label: string, value: string) => {
        if (isPointer(value) || !(/\d/.test(value) || value.length >= 16)) return all;
        return `${before}${cut(nameOf(label))}`;
      }),
    )
    .join(MASK);
  if (opts.outside)
    out = out
      .split(MASK)
      .map((part) => part.replace(SET, (all, before: string, label: string, value: string) => (isDrawnOver(value) ? all : `${before}${cut(nameOf(label))}`)))
      .join(MASK);
  if (!opts.known) out = out.replace(RANDOM, (run) => (looksRandom(run) ? cut('a long random key') : run));
  return { text: out, count, kinds: [...kinds] };
}

/** The kinds of token of a known shape in a text, such as the bytes of a picture read as letters, where a label means nothing. */
export const tokensIn = (text: string): readonly string[] => PREFIXED.filter(([, shape]) => text.search(shape) >= 0).map(([kind]) => kind);

/**
 * The kinds of secret in words read out of a file: as they were read, and
 * with the spaces in each line taken out, since a picture's reader breaks a
 * long token where the letters stand apart. Without spaces only a token of a
 * known shape counts, or a form's own labels would read as passwords.
 */
export function secretsRead(text: string): readonly string[] {
  return [...new Set([...maskSecrets(text, { outside: true, known: true }).kinds, ...tokensIn(text.replace(/[^\S\n]+/g, ''))])];
}

/** A tally kept while masking a batch: how many values, and how many in each ticket by its key. */
export interface MaskTally {
  count: number;
  readonly tickets: Map<string, number>;
  /** How many in each wiki page, by its id (VAN-3202). */
  readonly pages: Map<string, number>;
}

function maskTicket(t: Ticket, tally: MaskTally): Ticket {
  let n = 0;
  const m = (s: string): string => {
    const r = maskSecrets(s);
    n += r.count;
    return r.text;
  };
  const opt = (s: string | undefined): string | undefined => (s === undefined ? s : m(s));
  const out: Ticket = {
    ...t,
    title: m(t.title),
    body: m(t.body),
    fields: Object.fromEntries(Object.entries(t.fields).map(([k, v]) => [k, v.type === 'text' ? { ...v, value: m(v.value) } : v])),
    comments: t.comments.map((c) => ({ ...c, text: m(c.text) })),
    ...(t.history ? { history: t.history.map((h) => ({ ...h, changes: h.changes.map((c) => ({ ...c, ...(c.from !== undefined ? { from: opt(c.from) } : {}), ...(c.to !== undefined ? { to: opt(c.to) } : {}) })) })) } : {}),
  };
  if (n) {
    tally.count += n;
    tally.tickets.set(t.key, (tally.tickets.get(t.key) ?? 0) + n);
  }
  return out;
}

/** A set of tickets with every text masked, for a tracker import that reads them outside a batch. */
export function maskTickets(tickets: readonly Ticket[]): { readonly tickets: Ticket[]; readonly tally: MaskTally } {
  const tally: MaskTally = { count: 0, tickets: new Map(), pages: new Map() };
  return { tickets: tickets.map((t) => maskTicket(t, tally)), tally };
}

type Fact = NonNullable<Batch['entities'][number]['facts']>[string];

function maskFact(v: Fact, m: (s: string) => string): Fact {
  if (typeof v === 'string') return m(v);
  if (Array.isArray(v)) return v.map((x) => maskFact(x, m));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskFact(x, m)]));
  return v;
}

/**
 * Every text a batch brings in, masked: tickets (title, body, text fields,
 * comments, history), entities (name, subtitle, description, facts, the
 * facts a box shows, what is open on them), open items, commits (title
 * and diff), a tracker's versions (name and description), and what a team uses in it (names, details, and queries). Keys, ids, links, and times are left as they are: they name
 * things, and a secret is never one.
 */
export function maskBatch(batch: Batch): { readonly batch: Batch; readonly tally: MaskTally } {
  const tally: MaskTally = { count: 0, tickets: new Map(), pages: new Map() };
  const m = (s: string): string => {
    const r = maskSecrets(s);
    tally.count += r.count;
    return r.text;
  };
  const opt = (s: string | undefined): string | undefined => (s === undefined ? s : m(s));
  const item = <T extends { title: string }>(i: T): T => ({ ...i, title: m(i.title) });
  const out: Batch = {
    ...batch,
    entities: batch.entities.map((e) => ({
      ...e,
      name: m(e.name),
      ...(e.subtitle !== undefined ? { subtitle: opt(e.subtitle) } : {}),
      ...(e.description !== undefined ? { description: opt(e.description) } : {}),
      ...(e.facts ? { facts: Object.fromEntries(Object.entries(e.facts).map(([k, v]) => [k, maskFact(v, m)])) } : {}),
      ...(e.display ? { display: e.display.map((d) => ({ ...d, value: m(d.value) })) } : {}),
      ...(e.items ? { items: e.items.map(item) } : {}),
    })),
    ...(batch.items ? { items: batch.items.map(item) } : {}),
    ...(batch.changes ? { changes: batch.changes.map((c) => ({ ...c, commits: c.commits.map((k) => ({ ...k, ...(k.title !== undefined ? { title: opt(k.title) } : {}), files: k.files.map((f) => ({ ...f, ...(f.patch !== undefined ? { patch: opt(f.patch) } : {}) })) })) })) } : {}),
    ...(batch.tickets ? { tickets: batch.tickets.map((t) => maskTicket(t, tally)) } : {}),
    ...(batch.setup ? { setup: maskSetup(batch.setup, m) } : {}),
    ...(batch.wiki ? { wiki: maskWiki(batch.wiki, tally) } : {}),
  };
  return { batch: out, tally };
}

/** A tracker's setup with every text a person wrote masked: its versions' names and descriptions, its dashboards' names, titles, and queries, and what its team uses. */
function maskSetup(s: TrackerSetup, m: (text: string) => string): TrackerSetup {
  const { versions, dashboards, uses } = s;
  return {
    ...s,
    ...(versions ? { versions: { ...versions, list: versions.list.map((v) => ({ ...v, name: m(v.name), ...(v.description !== undefined ? { description: m(v.description) } : {}) })) } } : {}),
    ...(dashboards ? { dashboards: { ...dashboards, list: dashboards.list.map((d) => ({ ...d, name: m(d.name), tiles: d.tiles.map((t) => ({ ...t, title: m(t.title) })) })), filters: dashboards.filters.map((f) => ({ ...f, name: m(f.name), ...(f.jql !== undefined ? { jql: m(f.jql) } : {}) })) } } : {}),
    ...(uses ? { uses: { ...uses, parts: uses.parts.map((p) => ({ ...p, things: p.things.map((x) => ({ ...x, name: m(x.name), ...(x.about !== undefined ? { about: m(x.about) } : {}), ...(x.query !== undefined ? { query: m(x.query) } : {}) })) })) } } : {}),
  };
}

/** A wiki's pages with every text masked: each page's title, Markdown, and text fields, counted by page (VAN-3202). */
function maskWiki(wiki: Wiki, tally: MaskTally): Wiki {
  const pages = wiki.pages?.map((p) => {
    let n = 0;
    const m = (s: string): string => {
      const r = maskSecrets(s);
      n += r.count;
      return r.text;
    };
    const out: WikiPage = { ...p, title: m(p.title), body: m(p.body), fields: Object.fromEntries(Object.entries(p.fields).map(([k, v]) => [k, v.type === 'text' ? { ...v, value: m(v.value) } : v])) };
    if (n) {
      tally.count += n;
      tally.pages.set(p.id, n);
    }
    return out;
  });
  const tree = wiki.tree?.map((t) => {
    const r = maskSecrets(t.title);
    tally.count += r.count;
    return r.count ? { ...t, title: r.text } : t;
  });
  return { ...wiki, ...(tree ? { tree } : {}), ...(pages ? { pages } : {}) };
}

/** How many masked values these texts hold, after maskBatch. */
export const masksInText = (texts: readonly string[]): number => texts.reduce((n, s) => n + s.split(MASK).length - 1, 0);

/** How many masked values a wiki page's text holds, after maskBatch. */
export function masksInPage(p: WikiPage): number {
  return masksInText([p.title, p.body, ...Object.values(p.fields).flatMap((v) => (v.type === 'text' ? [v.value] : []))]);
}

/** How many masked values a ticket's text holds, after maskBatch. */
export function masksIn(t: Ticket): number {
  const texts = [t.title, t.body, ...t.comments.map((c) => c.text), ...Object.values(t.fields).flatMap((v) => (v.type === 'text' ? [v.value] : [])), ...(t.history ?? []).flatMap((h) => h.changes.flatMap((c) => [c.from ?? '', c.to ?? '']))];
  return masksInText(texts);
}
