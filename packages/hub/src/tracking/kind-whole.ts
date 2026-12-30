/**
 * How a kind's file says its steps (VAN-3179 point 3). A kind with a base
 * names what it changes, under `kind.changes`; only a kind with no base
 * draws a whole lifecycle in a view. The flow editor, the trackers'
 * mirrors, and the hub's own conversion of older files all write a kind's
 * steps through `writeSteps`, and a save that still draws a whole
 * lifecycle over a base is refused with the changes to write in its place.
 */
import { Document as YamlDocument, isMap, isSeq, parseDocument } from 'yaml';
import { parseDocumentText, type Document, type KindChanges } from '@vantage/model';
import type { KindDef } from './kinds.ts';
import { asDrawn } from './proof-shows.ts';
import { applyChanges, changesFrom, layActors, type Lifecycle } from './kind-changes.ts';

/** The lifecycle a kind's file draws whole, as a view of its own. */
export function wholeOf(doc: Document): Lifecycle | undefined {
  const v = doc.kind?.lifecycle ? doc.views.find((x) => x.id === doc.kind!.lifecycle) : undefined;
  return v?.kind === 'lifecycle' ? { states: v.states, moves: v.moves.filter((m) => !m.free).map(layActors), binding: !!v.binding, free: !!v.free } : undefined;
}

/** The steps a kind's file gives it over this base, before its word on Sprout's work lays over them. */
export function stepsOf(yaml: string, base: KindDef | undefined): Lifecycle | undefined {
  const doc = parseDocumentText(yaml, 'kind.vantage.yaml').document;
  if (!doc?.kind) return undefined;
  return doc.kind.changes && base ? applyChanges(doc.kind.name, doc.kind.changes, base) : (wholeOf(doc) ?? (base && asDrawn(base)));
}

/** Lines a person reads and edits: each state and move on one line. */
function changesNode(text: YamlDocument, changes: KindChanges) {
  const node = text.createNode(changes);
  for (const path of [['states'], ['moves'], ['leave_out', 'moves']]) {
    const list = node.getIn(path);
    if (isSeq(list)) for (const item of list.items) if (isMap(item)) item.flow = true;
  }
  const left = node.getIn(['leave_out', 'states']);
  if (isSeq(left)) left.flow = true;
  return node;
}

/**
 * Writes a kind's steps into its file as what they change from its base,
 * and takes out a whole lifecycle an older file drew, with its view. Steps
 * that are the base's own leave nothing in the file.
 */
export function writeSteps(text: YamlDocument, base: Lifecycle, want: Lifecycle): void {
  const block = text.get('kind');
  if (!isMap(block)) throw new Error('this document holds no kind');
  const drew = block.get('lifecycle');
  block.delete('lifecycle');
  const views = text.get('views');
  if (typeof drew === 'string' && isSeq(views)) {
    const at = views.items.findIndex((v) => isMap(v) && v.get('id') === drew && v.get('kind') === 'lifecycle');
    if (at >= 0) views.items.splice(at, 1);
    if (!views.items.length) text.delete('views');
  }
  const changes = changesFrom(base, want);
  // A block written on one line opens up, so its changes read a line each.
  if (changes) {
    block.flow = false;
    block.set('changes', changesNode(text, changes));
  }
  else block.delete('changes');
}

/** A file that draws a whole lifecycle over this base, as one that names only what it changes; undefined when it draws none. */
export function asChanges(yaml: string, base: KindDef): string | undefined {
  const doc = parseDocumentText(yaml, 'kind.vantage.yaml').document;
  const whole = doc?.kind?.base !== undefined ? wholeOf(doc) : undefined;
  if (!whole) return undefined;
  const text = parseDocument(yaml);
  writeSteps(text, base, whole);
  return text.toString({ lineWidth: 0 });
}

/** Why a file that draws a whole lifecycle over a base is not saved, with the text to write in its place. */
export function wholeRefusal(doc: Document, base: Lifecycle): string {
  const kind = doc.kind!;
  const whole = wholeOf(doc);
  const changes = whole ? changesFrom(base, whole) : undefined;
  const text = new YamlDocument({});
  if (changes) text.set('changes', changesNode(text, changes));
  const instead = changes ? `and name only what it changes, under kind:\n${text.toString({ lineWidth: 0 })}` : 'with nothing in their place: its steps are its base\'s own ';
  return `kind ${kind.name} builds on ${kind.base} and draws a whole lifecycle, so no later fix to its base would reach it. Take kind.lifecycle and the view ${kind.lifecycle} out, ${instead}(guide#change-a-bases-steps)`;
}
