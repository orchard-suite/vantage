/**
 * Who reads each thing `vantage_item` is sent (VAN-0014 point 5): every
 * text field of every action, by its path, with `*` for a place in a list
 * or a name in a map. A field for a person is read by the cold reader
 * before they see it; a field with no reader named here fails
 * item-readers.test.ts, so a new kind of message cannot ship unread.
 */
import { z } from 'zod';
import { ITEM } from './item-tool.ts';

/**
 * - `person`: words a person reads. The hub reads them first.
 * - `title`: a title, which the title judge reads (VAN-3150).
 * - `note`: for a person or the next agent, as the note's own `reader`,
 *   `reply_to`, `to`, and `audience` say.
 * - `agent`: for whoever works the item next. People see it folded.
 * - `proof`: evidence, kept to the letter.
 * - `name`: an id, a key, an address, a value of a list, or a command.
 */
export type FieldReader = 'person' | 'title' | 'note' | 'agent' | 'proof' | 'name';

export const ITEM_READERS: Readonly<Record<string, FieldReader>> = {
  item: 'name',
  command: 'name',
  key: 'name',
  title: 'title',
  move: 'name',
  kind: 'name',
  'labels.*': 'name',
  owner: 'name',
  note: 'note',
  reader: 'name',
  from: 'name',
  to: 'name',
  audience: 'name',
  'answer_from.*.page': 'name',
  'answer_from.*.quote': 'proof',
  'files.*': 'name',
  'send_to.*': 'name',
  'checkpoint.id': 'name',
  'checkpoint.round': 'name',
  'checkpoint.fields.*': 'person',
  revision: 'name',
  on: 'name',
  hold: 'name',
  release: 'name',
  abort: 'person',
  'link.rel': 'name',
  'link.target': 'name',
  'link.why': 'person',
  'unlink.rel': 'name',
  'unlink.target': 'name',
  'unlink.why': 'person',
  place: 'name',
  'place.before': 'name',
  'place.after': 'name',
  plan: 'name',
  'handout.name': 'name',
  'handout.words': 'agent',
  'handout.items.*': 'name',
  'handout.query': 'name',
  'handout.by': 'name',
  'handout.from': 'name',
  began: 'name',
  'finish.move': 'name',
  'finish.summary': 'person',
  'finish.proof.*': 'proof',
  'finish.handoff': 'agent',
  'finish.ended': 'name',
  'finish.cost.currency': 'name',
  ask: 'person',
  header: 'person',
  why: 'person',
  stuck: 'person',
  detail: 'agent',
  'choices.*.label': 'person',
  'choices.*.line': 'person',
  'choices.*.because': 'person',
  'fields.*.name': 'name',
  'fields.*.label': 'person',
  'fields.*.kind': 'name',
  'fields.*.hint': 'person',
  send: 'person',
  asks: 'name',
  'work.title': 'title',
  'work.done.*': 'agent',
  'work.template': 'name',
  reword: 'name',
  explain: 'name',
  'withdraw.note': 'person',
  'withdraw.question': 'name',
  'task.steps.*.title': 'person',
  'task.steps.*.body': 'person',
  'task.steps.*.needs': 'name',
  'task.steps.*.because': 'person',
  'task.steps.*.act': 'name',
  'task.steps.*.check.connector': 'name',
  'task.steps.*.check.path': 'name',
  'task.steps.*.check.catalog': 'name',
  'task.steps.*.check.tool': 'name',
  'task.steps.*.check.hub': 'name',
  'task.steps.*.check.read': 'name',
  'task.steps.*.check.pass.*': 'name',
  'task.steps.*.check.has': 'name',
  'task.steps.*.check.lacks': 'name',
  'task.steps.*.check.watch.*': 'name',
  'task.steps.*.check.found': 'person',
  'task.steps.*.unseen': 'agent',
  'task.steps.*.verify': 'agent',
  'task.steps.*.watch.*': 'name',
  'task.to': 'name',
  'task.late': 'person',
  delegate: 'name',
  start: 'name',
  'start.on': 'name',
  'start.plan': 'name',
  'accept.*': 'name',
  'undo.run': 'name',
  'stand.scope': 'name',
  area: 'name',
  as: 'name',
  join: 'name',
  snooze: 'name',
  'discard.note': 'person',
  'discard.to': 'name',
  'restore.note': 'person',
  'detach.file': 'name',
  'detach.note': 'person',
  'holds.note': 'person',
  'holds.change': 'name',
  'holds.version': 'name',
  'showcase.file': 'name',
  'showcase.sentence': 'person',
  'showcase.none': 'person',
  'showcase.ask': 'name',
  'tick.criterion': 'name',
  'tick.commit': 'name',
  'tick.check': 'proof',
  'tick.note': 'proof',
  'tick.picture': 'name',
  'promote.criterion': 'name',
  'promote.kind': 'name',
  'demote.note': 'person',
  'split.into.*.title': 'title',
  'split.into.*.body': 'agent',
  'split.into.*.labels.*': 'name',
  'split.into.*.links.*.rel': 'name',
  'split.into.*.links.*.target': 'name',
  'split.note': 'person',
  'merge.into': 'name',
  'merge.note': 'person',
  'stamp.start': 'name',
  'stamp.end': 'name',
  'stamp.title': 'title',
  'note_edit.text': 'note',
  'note_edit.audience': 'name',
  'note_retract.reason': 'person',
  'note_settle.outcome': 'person',
  'suggest.move': 'name',
  'suggest.values.*': 'name',
  'suggest.why.*': 'person',
  'suggest.duplicate': 'name',
  'suggest.unsure': 'person',
  'suggest.set.need': 'person',
  'suggest.set.work': 'name',
  'suggest.set.new.title': 'title',
  'suggest.set.new.kind': 'name',
  'suggest.set.with': 'name',
  'align.verdict': 'name',
  'align.brief': 'person',
  'align.line.record': 'name',
  'align.line.quote': 'proof',
  'attach.name': 'name',
  'attach.data': 'name',
  'attach.contentType': 'name',
  'attach.caption': 'person',
  'attach.shot.screen': 'name',
  'attach.shot.when': 'name',
  'attach.shot.data': 'name',
};

/** One text an action carries: where it sits (`choices.0.line`), and the path it is declared under (`choices.*.line`). */
export interface SentText {
  readonly at: string;
  readonly path: string;
  readonly text: string;
}

/** Every text an action carries, in the order it was sent, by the declared paths. */
export function textsOf(action: object): SentText[] {
  const out: SentText[] = [];
  const walk = (v: unknown, at: string[], path: string[]): void => {
    if (typeof v === 'string') out.push({ at: at.join('.'), path: path.join('.'), text: v });
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...at, String(i)], [...path, '*']));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, [...at, k], [...path, named(path, k)]);
  };
  // A key of a map is read by its map's declaration, and a field of an object by its own name.
  const named = (path: readonly string[], k: string): string => {
    const own = [...path, k].join('.');
    return ITEM_READERS[own] !== undefined || Object.keys(ITEM_READERS).some((d) => d.startsWith(`${own}.`)) ? k : '*';
  };
  walk(action, [], []);
  return out;
}

/** An action with other words in the places named, and everything else as it was sent. */
export function withTexts<A extends object>(action: A, words: ReadonlyMap<string, string>): A {
  if (!words.size) return action;
  const out = structuredClone(action);
  for (const [at, text] of words) {
    const parts = at.split('.');
    const last = parts.pop()!;
    let host: unknown = out;
    for (const k of parts) host = (host as Record<string, unknown> | undefined)?.[k];
    if (host && typeof host === 'object') (host as Record<string, unknown>)[last] = text;
  }
  return out;
}

interface Node {
  readonly $ref?: string;
  readonly type?: string | readonly string[];
  readonly enum?: readonly unknown[];
  readonly maxLength?: number;
  readonly anyOf?: readonly Node[];
  readonly oneOf?: readonly Node[];
  readonly allOf?: readonly Node[];
  readonly properties?: Readonly<Record<string, Node>>;
  readonly additionalProperties?: Node | boolean;
  readonly items?: Node;
}

let limits: ReadonlyMap<string, number | undefined> | undefined;

/** Every text field an action may carry, by its path, with the most characters it holds where its schema says. */
export function itemTexts(): ReadonlyMap<string, number | undefined> {
  if (limits) return limits;
  const root = z.toJSONSchema(z.object(ITEM.shape), { io: 'input', unrepresentable: 'any' }) as Node & { readonly $defs?: Readonly<Record<string, Node>> };
  const out = new Map<string, number | undefined>();
  const walk = (n: Node | undefined, at: readonly string[]): void => {
    if (!n) return;
    if (n.$ref) return walk(root.$defs?.[n.$ref.split('/').pop()!], at);
    for (const x of [...(n.anyOf ?? []), ...(n.oneOf ?? []), ...(n.allOf ?? [])]) walk(x, at);
    if (n.type === 'string' || n.enum?.some((e) => typeof e === 'string')) out.set(at.join('.'), n.maxLength);
    for (const [k, v] of Object.entries(n.properties ?? {})) walk(v, [...at, k]);
    if (typeof n.additionalProperties === 'object') walk(n.additionalProperties, [...at, '*']);
    walk(n.items, [...at, '*']);
  };
  walk(root.properties?.['actions']?.items, []);
  limits = out;
  return out;
}
