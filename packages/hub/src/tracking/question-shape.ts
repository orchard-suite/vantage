/**
 * What a question on an item carries beside its words (VAN-3142, VAN-3147):
 * a header, why it is asked now, and choices with a pick and its reason, or
 * `words` when the answer is a fact only the person holds. A question the
 * hub writes itself also says what led to it, what each answer starts, and
 * what stays stuck with no answer (VAN-0014): the hub holds those facts.
 */
import type { GrantAct, HeldStepNeeds, QuestionField, StepCheck, StepNeeds } from '@vantage/mcp';
import { plainText } from '../decisions/lead.ts';

/** One choice a question offers (VAN-3142): its label, a line that says what it does and costs, and whether it is the asker's pick. */
export interface Choice {
  readonly label: string;
  /** The words its button says, on a card whose answers every card of its sort shares (a Start card). */
  readonly says?: string;
  readonly line: string;
  readonly pick?: true;
  /** Why the asker picks it, on a pick (VAN-3147). */
  readonly because?: string;
  /** What picking it starts, on a question the hub wrote (VAN-0014 point 2). */
  readonly then?: string;
  /** The owner picking it gives the item, on the hub's own question of who owns it (VAN-0014 point 4). */
  readonly owner?: { readonly kind: 'user' | 'team'; readonly id: string };
}

/**
 * The things an agent may ask a person (VAN-3186 point 3, ORC-2007): a
 * ruling where the work clashes with a record, a choice between two answers
 * that are each the best, a fact only the person holds (yours, in words or
 * fields), or their yes to an act the agent can do and a rule keeps the
 * choice of for them, with no action to ask a run of (yes). Leave to start
 * or go on, and where a thing is filed, are the agent's to settle.
 */
export const ASKS = ['ruling', 'choice', 'yours', 'yes'] as const;
export type Asks = (typeof ASKS)[number];

/**
 * A Start card (VAN-3201): the work an item waits on, which belongs to
 * another job, as the agent stuck on it would file it. The card files
 * nothing. Its person's press on Start files the item from these lines,
 * makes the item the card sits on wait on it, and starts it, in one act,
 * now or on a day they pick. It has no second answer: what goes on until
 * they start is said on the card, and never a button (VAN-3201).
 */
export interface StartAsk {
  /** The new item's title. */
  readonly title: string;
  /** Its "done when" lines. */
  readonly done: readonly string[];
  /** The agent template that makes it, by name; none, and Start runs it where the person runs new work. */
  readonly template?: string;
}

/** A Start card's one choice. */
export const START = 'Start';
/** A person's no to another person who waits to hear it (VAN-2045). */
export const NOT_NOW = 'Not now';

/** A choice's words that only say nothing happens. */
const IDLE_LABEL = /^(no,? (thanks|thank you|leave it)|no change|not (right )?(now|yet|today)|(maybe |decide )?later|wait|hold( (it|this|that|them|things|everything|off|on))?|skip( (it|this))?|do nothing|nothing|leave (it|this|that|them|things|everything)( (alone|be|off|open|as (it|they|things) (is|are)|as is))?|keep (it|this|them|things|everything) (as (is|(it|they) (is|are))|for now)|(keep|leave) (it|this|that|them|things|everything) (paused|planned|parked|waiting|on hold|(for )?later))( for now)?[.!]?$/i;

/**
 * Whether a choice only says that nothing happens: doing nothing is what no
 * answer does, so the card says what that means and never makes it a button.
 * To a question that wants a yes, a plain no is that too. In a ruling and in
 * a fact only the person holds, the same words are an answer.
 */
export const isIdle = (c: Pick<Choice, 'label' | 'says'>, asks?: Asks): boolean => {
  const said = (c.says ?? c.label).trim();
  return asks !== 'ruling' && asks !== 'yours' && (IDLE_LABEL.test(said) || (asks === 'yes' && /^no\b/i.test(said)));
};

/** A question without the choices that only say nothing happens; what such a choice said becomes what the card says of no answer. An approver's answer and a yes another person waits for keep theirs. */
export function withoutIdle(q: QuestionShape): QuestionShape {
  if (q.gate || q.approval || q.step || q.helped || q.rate) return q;
  const idle = q.choices?.filter((c, i) => (q.start ? i > 0 : isIdle(c, q.asks))) ?? [];
  const left = q.choices?.filter((c) => !idle.includes(c)) ?? [];
  if (!idle.length || !left.length) return q;
  return { ...q, choices: left, silent: q.silent ?? idle[0]!.line };
}

/** A question's shape beside its words (VAN-3142, VAN-3147): its header, why it is asked now, and its choices, or `words` for a fact only the person holds. */
export interface QuestionShape {
  readonly header?: string;
  readonly why?: string;
  readonly choices?: readonly Choice[];
  readonly multi?: true;
  readonly words?: true;
  /** It is a step the person does (VAN-3188): its one choice says they did it, and words say why they cannot. */
  readonly step?: true;
  /** On a step: which presence it needs. A step from before ORC-2007 may still say hands. */
  readonly needs?: HeldStepNeeds;
  /** On a step of the body, a sign-in, or another human: why no tool can do the act. */
  readonly because?: string;
  /** On a step the hub said again in plainer words: the words its asker sent, so the same step sent again is known. */
  readonly sent?: string;
  /** On a step: the Done when line it blocks, by its number. */
  readonly blocks?: number;
  /** A question that asks for values (ORC-2007 point 3): the fields its one card takes. Sending them is the yes. */
  readonly fields?: readonly QuestionField[];
  /** On a step that is an act the hub keeps for people: the act, when a person may grant it to their agents, so its card offers the grant. */
  readonly act?: GrantAct;
  /** On a step a run asks after its person already did an earlier step it asked on the item: why it was not known at the start. */
  readonly late?: string;
  /** On a step: how the hub tells it is done by itself, so its person is never asked whether they did it. */
  readonly check?: StepCheck;
  /** On a step no machine can see: why, so its person's press ends it. */
  readonly unseen?: string;
  /** On a step no machine can see: what the side that asked runs itself after the press, and what that must show. The press is never the proof. */
  readonly verify?: string;
  /** On a step no machine can see: what its person will change, so a report that one changed shows on its row and wakes the run that waits. */
  readonly watch?: readonly string[];
  /** Which of the three things it asks, on a question an agent asked (VAN-3186). */
  readonly asks?: Asks;
  /** What happened on the item that led here, on a question the hub wrote. */
  readonly before?: string;
  /** What stays stuck with no answer, in its writer's words. */
  readonly silent?: string;
  /** What only the agent who works it next needs: its card keeps it folded. */
  readonly detail?: string;
  /** It is a Start card: the work to file and start on its person's press. */
  readonly start?: StartAsk;
  /** It asks for the yes a start waits on (VAN-2045): only someone who may start builders in the space answers it. */
  readonly gate?: StartGate;
  /** It asks an approver for their yes on a request (VAN-3155 point 8): only the people it asks answer it. */
  readonly approval?: ApprovalAsk;
  /** A yes to it is followed by how it went, from 1 to 5 (rating.ts). */
  readonly rate?: true;
  /** Whether it is solved, asked about the hub's own answer while the team still has the request: how the desk did is not in it. */
  readonly helped?: true;
}

/** An approver's yes: which approver of the request's type it is for, and a digest of the words it is given to. */
export interface ApprovalAsk {
  readonly who: string;
  readonly of: string;
  /** The yes is for the words of a reply that waits as a draft, by its note's id, and not for the request. */
  readonly draft?: number;
}

/** The two answers an approver gives. */
export const APPROVE = 'Approve';
export const DECLINE = 'Decline';

/** The starts one question asks a yes for: every item it covers, by id, all in one space, and the person who asked for them. */
export interface StartGate {
  readonly items: readonly string[];
  readonly by: string;
}

/** SQL: a question on the item under this alias asks for something other than the yes its start waits on, so nothing moves the item until a person answers. */
export const asksOf = (a: string): string => `(jsonb_array_length(${a}.questions) > 0 and exists (select 1 from jsonb_array_elements(${a}.questions) aq where not (aq ? 'gate')))`;

/** SQL: a question open on the item under this alias holds it until someone answers. Whether the hub's own answer solved it holds nothing: its team takes the request meanwhile. */
export const holdingAsk = (a: string): string => `(jsonb_array_length(${a}.questions) > 0 and jsonb_path_exists(${a}.questions, '$[*] ? (!exists(@.helped))'))`;

/** The open question that says who moves the item next: the first that asks something of the item itself, and the yes its start waits on only when nothing else is asked. Whether the hub's own answer solved it moves nothing on, so it is never the one. */
export const questionMoving = <Q extends { readonly gate?: StartGate; readonly helped?: true }>(s: { readonly questions: readonly Q[] }): Q | undefined => {
  const open = s.questions.filter((q) => !q.helped);
  return open.find((q) => !q.gate) ?? open[0];
};

/** The one choice a step offers: the person did it. */
export const STEP_DONE = 'I did it';

/** What the side that asked runs after a press on a step that never said: one from before every step had to. */
export const VERIFY_ANYWAY = 'try what the step was for, and see that it works';

/** The way out every step offers (VAN-3188 point 6): the person ends it with no act, the work goes on, and it counts against whoever wrote it. */
export const STEP_NOT_NEEDED = 'Not needed';

/** How the answer of a step that took a secret begins: the rest names where only its reader finds it, which no page draws. */
export const SECRET_TYPED = 'I typed the secret.';

/** The answer the hub gives a step its check passed: nobody pressed anything. */
export const STEP_FOUND = 'The hub found it done';

/** Who saw a step done: the hub's own text, the catalog, a connector, or the side that asked, which tried what the step was for. */
export const STEP_VIAS = ['hub', 'catalog', 'connector', 'agent'] as const;
export type StepVia = (typeof STEP_VIAS)[number];

/** What the asking side said of an open step after its person pressed Explain: what it asks, how to do it, and why it is still needed, or, from Sprout alone, why it may not be. */
export interface StepSaid {
  readonly text: string;
  readonly by: 'sprout' | 'agent';
  readonly doubt?: true;
}

/** A report that a thing a step watches changed, where the hub cannot read the thing: when, who reported it, and the thing. */
export interface StepHeard {
  readonly at: string;
  readonly by: string;
  readonly thing: string;
  /** The report's own id, so one delivered twice is kept once. */
  readonly event?: string;
}

/** A question's title: the bold words it opens with, else its first line. */
export const headOf = (text: string): string => (/^\*\*(.+?)\*\*/.exec(text)?.[1] ?? text.split('\n')[0] ?? '').trim();

/** The most of an ask's own words a row or a line repeats. */
const TITLE_MAX = 80;

/** An ask in a few words, for a row or a line that points at its card: its header, else its title in plain words. A step's header is the same on every step, so a step is always named by its title. */
export function askTitle(q: Pick<QuestionShape, 'header' | 'step'> & { readonly text: string }): string {
  if (q.header && !q.step) return q.header;
  const line = plainText(headOf(q.text));
  const one = line.split(/(?<=[.?!])\s/)[0] ?? line;
  return one.length > TITLE_MAX ? `${one.slice(0, TITLE_MAX - 1).trimEnd()}…` : one;
}

const STEP_CHECK = 'step:';

/** A step's check among its item's checks: named for its question, apart from the checks its kind names. */
export const stepCheckName = (questionId: string): string => `${STEP_CHECK}${questionId}`;

/** The step a check's name is for, or nothing when it is a kind's named check. */
export const stepOfCheck = (name: string): string | undefined => (name.startsWith(STEP_CHECK) ? name.slice(STEP_CHECK.length) : undefined);

/** The shape of a step a person does for the item (VAN-3188): a card on the work it blocks, ended by its one choice. */
export const stepShape = (s: { readonly needs?: StepNeeds; readonly act?: GrantAct; readonly late?: string; readonly check?: StepCheck; readonly unseen?: string; readonly verify?: string; readonly watch?: readonly string[]; readonly because?: string; readonly sent?: string; readonly blocks?: number } = {}): QuestionShape => ({ header: 'A step for you', why: 'This work goes on when you have done this.', choices: [{ label: STEP_DONE, line: 'You did it. An agent checks that it worked, and goes on.' }, { label: STEP_NOT_NEEDED, line: 'You do nothing, and the work goes on without it.' }], asks: 'yours', step: true, ...(s.needs ? { needs: s.needs } : {}), ...(s.act ? { act: s.act } : {}), ...(s.late ? { late: s.late } : {}), ...(s.check ? { check: s.check } : {}), ...(s.unseen ? { unseen: s.unseen } : {}), ...(s.verify ? { verify: s.verify } : {}), ...(s.watch?.length ? { watch: s.watch } : {}), ...(s.because ? { because: s.because } : {}), ...(s.sent ? { sent: s.sent } : {}), ...(s.blocks ? { blocks: s.blocks } : {}) });

/** A choice of a question the hub writes: it always says what picking it starts. */
export type HubChoice = Choice & { readonly then: string };

/** The shape of a question the hub writes itself (VAN-0014 point 4): every field a cold reader needs is required, so a new hub line cannot leave one out. */
export interface HubShape {
  readonly header: string;
  readonly why: string;
  readonly before: string;
  readonly silent: string;
  readonly choices?: readonly HubChoice[];
  readonly words?: true;
  readonly gate?: StartGate;
  readonly approval?: ApprovalAsk;
  readonly rate?: true;
}

/** A question the hub writes: its words and its shape. */
export interface HubQuestion {
  readonly text: string;
  readonly shape: HubShape;
}

/** The shape's fields an event carries, with none it leaves out. */
export const shapeIn = (d: QuestionShape): QuestionShape => ({ ...(d.header ? { header: d.header } : {}), ...(d.why ? { why: d.why } : {}), ...(d.choices ? { choices: d.choices } : {}), ...(d.multi ? { multi: true as const } : {}), ...(d.words ? { words: true as const } : {}), ...(d.helped ? { helped: true as const } : {}), ...(d.step ? { step: true as const } : {}), ...(d.needs ? { needs: d.needs } : {}), ...(d.act ? { act: d.act } : {}), ...(d.late ? { late: d.late } : {}), ...(d.check ? { check: d.check } : {}), ...(d.unseen ? { unseen: d.unseen } : {}), ...(d.verify ? { verify: d.verify } : {}), ...(d.watch?.length ? { watch: d.watch } : {}), ...(d.because ? { because: d.because } : {}), ...(d.sent ? { sent: d.sent } : {}), ...(d.blocks ? { blocks: d.blocks } : {}), ...(d.fields?.length ? { fields: d.fields } : {}), ...(d.asks ? { asks: d.asks } : {}), ...(d.before ? { before: d.before } : {}), ...(d.silent ? { silent: d.silent } : {}), ...(d.detail ? { detail: d.detail } : {}), ...(d.start ? { start: d.start } : {}), ...(d.gate ? { gate: d.gate } : {}), ...(d.approval ? { approval: d.approval } : {}), ...(d.rate ? { rate: true as const } : {}) });

/** A question in one line, for a list: what it asks, its choices, and the asker's pick with its reason. */
/** A question in a few words, for a line that points at its card: its first sentence, its choices, and the asker's pick. */
export function questionShort(q: QuestionShape & { readonly text: string; readonly options?: readonly string[] }): string {
  const first = (q.text.split('\n').find((l) => l.trim()) ?? '').replace(/\*\*/g, '').trim();
  const asks = /^[\s\S]*?[?.](?=\s|$)/.exec(first)?.[0] ?? first;
  const labels = q.choices?.map((c) => c.label) ?? q.options ?? [];
  const pick = q.choices?.find((c) => c.pick);
  return `${asks}${labels.length ? ` (${labels.join(' / ')})` : ''}${pick ? `; pick: ${pick.label}` : ''}`;
}

export function questionLine(q: QuestionShape & { readonly text: string; readonly options?: readonly string[] }): string {
  const asks = (q.text.split('\n').find((l) => l.trim()) ?? '').replace(/\*\*/g, '').trim();
  const labels = q.choices?.map((c) => c.label) ?? q.options ?? [];
  const pick = q.choices?.find((c) => c.pick);
  return `${asks}${labels.length ? ` (${labels.join(' / ')})` : ''}${pick ? `; the asker's pick: ${pick.label}${pick.because ? `, because: ${pick.because}` : ''}` : ''}`;
}
