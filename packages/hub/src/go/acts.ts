/**
 * The one front door for acts that start outside the hub (VAN-5076):
 * `/go/<act>?<inputs>`. A door outside (the Outlook button, a phone's
 * share, a bookmark, an agent writing a link) builds its address with
 * `goLink`, and the hub reads it with `readGo`. Pure, so the app and every
 * door run it as it is.
 *
 * A link never acts. It fills in what the act's own page already has (a
 * conversation's draft, the create form), and the person's press does the
 * rest, through the write the page always used. Inputs point at things
 * (an email by its id, a page by its address, an item by its key); the
 * one exception is the person's own words, `say`.
 *
 * The act names and their inputs are a contract the doors outside depend
 * on: an act may take a new input, and is never renamed or dropped.
 */

/** Where every act's address starts. */
export const GO_PATH = '/go';

/** What one input holds, and the most it may. */
type InputKind = 'words' | 'label' | 'mail' | 'url' | 'item' | 'kind';

interface InputDef {
  readonly kind: InputKind;
  readonly says: string;
}

const INPUTS = {
  say: { kind: 'words', says: 'your own words, sent with what the link points at' },
  mail: { kind: 'mail', says: "an email, by its Internet message id (Outlook's internetMessageId)" },
  subject: { kind: 'label', says: "the email's subject, as its door read it, so the draft names it" },
  from: { kind: 'label', says: "who sent the email, as its door read it" },
  url: { kind: 'url', says: 'a page, by its address' },
  item: { kind: 'item', says: 'a work item, by its key' },
  kind: { kind: 'kind', says: 'the work type a new item goes in, by its address (space/work/kind)' },
  title: { kind: 'label', says: "the new item's title" },
} as const satisfies Record<string, InputDef>;

export type GoInput = keyof typeof INPUTS;

/** Every act, what it does, and the inputs it takes. */
export const GO_ACTS = {
  tell: { says: 'Hands the inputs to your chief of staff: your conversation of the day asks whether to send them, and you say yes.', inputs: ['say', 'mail', 'subject', 'from', 'url', 'item'] },
  ask: { says: 'Starts a new conversation with Sprout: it asks whether to send the inputs, and you say yes.', inputs: ['say', 'mail', 'subject', 'from', 'url', 'item'] },
  file: { says: 'Opens a new work item, filled in from the inputs, and you press Create.', inputs: ['kind', 'title', 'say', 'mail', 'subject', 'from', 'url'] },
} as const satisfies Record<string, { readonly says: string; readonly inputs: readonly GoInput[] }>;

export type GoAct = keyof typeof GO_ACTS;
export type GoInputs = Partial<Record<GoInput, string>>;

const LIMIT: Record<InputKind, number> = { words: 2000, label: 300, mail: 1000, url: 2000, item: 40, kind: 200 };

/** Whether a value fits what its input holds. */
function fits(kind: InputKind, v: string): boolean {
  if (!v.trim() || v.length > LIMIT[kind]) return false;
  switch (kind) {
    case 'mail':
      return /^<[^<>\s]+@[^<>\s]+>$/.test(v);
    case 'url':
      return /^https?:\/\/\S+$/.test(v);
    case 'item':
      return /^[A-Z][A-Z0-9]*-\d+$/.test(v);
    case 'kind':
      return /^[a-z0-9][a-z0-9-]*\/work\/[a-z0-9][a-z0-9-]*$/.test(v);
    default:
      return true;
  }
}

export const isGoAct = (name: string): name is GoAct => Object.hasOwn(GO_ACTS, name);

/** The address of an act on a hub, with its inputs; it refuses an input the act does not take, as `readGo` would. */
export function goLink(origin: string, act: GoAct, inputs: GoInputs): string {
  const q = new URLSearchParams();
  for (const [name, v] of Object.entries(inputs)) {
    if (v === undefined || v === '') continue;
    if (!(GO_ACTS[act].inputs as readonly string[]).includes(name)) throw new Error(`${act} takes no ${name}`);
    q.set(name, v);
  }
  const s = q.toString();
  return `${origin.replace(/\/+$/, '')}${GO_PATH}/${act}${s ? `?${s}` : ''}`;
}

export type GoRead = { readonly ok: true; readonly act: GoAct; readonly inputs: GoInputs } | { readonly ok: false; readonly why: string };

/** An act's address as the hub reads it: the act and its inputs, or why it cannot be one. */
export function readGo(act: string, query: URLSearchParams): GoRead {
  if (!isGoAct(act)) return { ok: false, why: `there is no act ${act || 'named'} here` };
  const takes = GO_ACTS[act].inputs as readonly GoInput[];
  const inputs: GoInputs = {};
  for (const [name, v] of query) {
    if (!(takes as readonly string[]).includes(name)) return { ok: false, why: `${act} takes no ${name}` };
    const input = name as GoInput;
    if (!fits(INPUTS[input].kind, v)) return { ok: false, why: `${name} is not ${INPUTS[input].says}` };
    inputs[input] = v;
  }
  if ((inputs.subject || inputs.from) && !inputs.mail) return { ok: false, why: 'subject and from name an email, so they come with mail' };
  return { ok: true, act, inputs };
}

/** What a message may point at: the inputs that name a thing, never the person's words. */
export type GoPoints = Pick<GoInputs, 'mail' | 'subject' | 'from' | 'url' | 'item'>;
const POINTS = ['mail', 'subject', 'from', 'url', 'item'] as const satisfies readonly (keyof GoPoints)[];

/** The inputs that point at things, or none when they point at nothing. */
export function pointsOf(inputs: GoInputs): GoPoints | undefined {
  const points: GoPoints = {};
  for (const name of POINTS) if (inputs[name]) points[name] = inputs[name];
  return Object.keys(points).length ? points : undefined;
}

/** What a message sent to the hub says it points at, read as a link's inputs are; why not, when it cannot be. */
export function readPoints(v: unknown): { readonly ok: true; readonly points: GoPoints } | { readonly ok: false; readonly why: string } {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return { ok: false, why: 'points are an object' };
  const points: GoPoints = {};
  for (const [name, value] of Object.entries(v)) {
    if (!(POINTS as readonly string[]).includes(name)) return { ok: false, why: `a message points at no ${name}` };
    const input = name as keyof GoPoints;
    if (typeof value !== 'string' || !fits(INPUTS[input].kind, value)) return { ok: false, why: `${name} is not ${INPUTS[input].says}` };
    points[input] = value;
  }
  if (!points.mail && !points.url && !points.item) return { ok: false, why: 'points name an email, a page, or an item' };
  if ((points.subject || points.from) && !points.mail) return { ok: false, why: 'subject and from name an email, so they come with mail' };
  return { ok: true, points };
}

/** Each act and its inputs in words, for the page that lists them. */
export function goActLines(): readonly { readonly act: GoAct; readonly says: string; readonly inputs: readonly { readonly name: GoInput; readonly says: string }[] }[] {
  return (Object.keys(GO_ACTS) as GoAct[]).map((act) => ({ act, says: GO_ACTS[act].says, inputs: GO_ACTS[act].inputs.map((name) => ({ name, says: INPUTS[name].says })) }));
}

/** A value inside quotes in a line, with its own quotes and breaks made plain. */
const quoted = (v: string): string => `"${v.replace(/["\r\n]+/g, ' ').trim()}"`;

/**
 * The lines that point at what the inputs name, as Sprout reads them, or an
 * item's description holds them: each thing by its reference, and for an
 * email, how to read it as the person, since the hub keeps no copy of their
 * mail (VAN-3157). A person sees the things themselves, as a card.
 */
export function pointerLines(inputs: GoInputs): string[] {
  const lines: string[] = [];
  if (inputs.mail) {
    const named = [inputs.subject ? quoted(inputs.subject) : undefined, inputs.from ? `from ${quoted(inputs.from)}` : undefined].filter(Boolean).join(' ');
    lines.push(`An email in my mailbox${named ? `, ${named}` : ''}. Read it as me with my Microsoft tools: GET /me/messages?$filter=internetMessageId eq '${inputs.mail.replace(/'/g, "''")}'`);
  }
  if (inputs.url) lines.push(`A page: ${inputs.url}`);
  if (inputs.item) lines.push(`The item @${inputs.item}`);
  return lines;
}

/** A person's words with what a door handed in after them, as Sprout and every reader of the conversation read it. */
export function withPoints(words: string, points: GoPoints | null | undefined): string {
  return [words, ...pointerLines(points ?? {})].filter((x) => x.trim()).join('\n\n');
}
