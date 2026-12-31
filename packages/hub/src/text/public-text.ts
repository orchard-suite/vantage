/**
 * The text of a request, or of a roadmap item a stakeholder reads, for a
 * person who reads its public view alone (VAN-3155 points 12 and 13). Each form here draws the view public-view.ts makes,
 * or the item's public stream, and asks nothing else of the item, so a
 * field an item gains is never in the asker's text until the view lists it.
 */
import { stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { headingOutline } from '@vantage/mcp';
import { askedText } from '../tracking/asker-shape.ts';
import type { Found } from '../tracking/access.ts';
import { moveText } from '../tracking/gate.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { find as findItems } from '../tracking/read.ts';
import { publicView, type BecameWork, type PublicQuestion, type PublicView } from '../tracking/public-view.ts';
import { beforeFiling, typeLine } from '../tracking/request-types.ts';
import { isRequest } from '../tracking/risk.ts';
import { listAddress } from './address.ts';
import { itemLink, titledLink } from './links.ts';
import { filesNamed } from './item-files.ts';
import type { TextThing } from './things.ts';

/** A piece of work in a line: its state, with its title and its link where the reader may have them. */
export function workLine(ctx: Pick<AppContext, 'config'>, w: BecameWork): string {
  const name = w.key && w.title && w.workspace ? titledLink(w.key, w.title, itemLink(ctx, w.workspace, w.key)) : w.title;
  return name ? `${name} (${w.state})` : `work in an area you are not cleared for (${w.state})`;
}

const askLine = (q: PublicQuestion): string => `${q.id}: ${q.text}${q.choices.length ? ` (${q.choices.map((c) => c.label).join(' | ')})` : ''}${q.yours ? ' (asked of you)' : ''}`;

/** How many asked, and on a request whether the reader is one, and how they become one. */
const askLineOf = (v: PublicView): string => `${askedText(v.asked)}${v.asks === undefined ? '' : v.asks ? (v.asked === 1 ? ', you' : ', and you are one of them') : v.open && v.class !== 'done' && v.class !== 'parked' ? `; need it too? vantage_item {"actions":[{"item":"${v.key}","join":true}]}` : ''}`;

const urlOf = (ctx: AppContext, v: PublicView): string => itemLink(ctx, v.workspace, v.key);

/** The view as text: a header of its fields, then the asker's words. */
export function publicText(ctx: AppContext, v: PublicView, files: readonly string[] = []): string {
  const header = {
    item: v.key,
    url: urlOf(ctx, v),
    view: v.asks === undefined ? "public: you read it as its space's stakeholder; the team's own notes are not shown (guide#stakeholders)" : `public: the words between ${v.asks ? 'you' : 'its askers'} and the team; the team's own notes are not shown (guide#who-reads-a-request)`,
    kind: `${v.kind} ${v.kindName}`,
    title: v.title,
    state: `${v.state} (${v.stateText}, ${v.class.replace('-', ' ')}, since ${v.since})`,
    ...(v.asks === undefined ? (v.horizon ? { horizon: v.horizon } : {}) : { private: !v.open }),
    asked: askLineOf(v),
    ...(v.filedBy ? { 'filed by': `${v.filedBy}, for you` } : {}),
    owner: v.owner ?? 'none',
    holders: [...v.holders],
    ...(v.type || v.labels.length ? { labels: { ...(v.type ? { type: v.type.name } : {}), ...Object.fromEntries(v.labels.map((l) => [l.name, l.value])) } } : {}),
    ...(v.line ? { 'declined against': `${v.line.ref}: ${v.line.quote}` } : {}),
    ...(v.approval ? { 'waits on approval': v.approval.says } : {}),
    ...(v.became.length ? { became: v.became.map((w) => workLine(ctx, w)) } : {}),
    ...(v.repeats ? { repeats: workLine(ctx, v.repeats) } : {}),
    ...(v.questions.length ? { asks: v.questions.map(askLine) } : {}),
    counts: `notes ${v.counts.notes}, files ${v.counts.files}, events ${v.counts.events}`,
    ...(files.length ? { files } : {}),
    moves: v.moves.length ? v.moves.map(moveText) : 'none open to you',
  };
  const text = `---\n${stringify(header, { lineWidth: 0 })}---\n`;
  return v.body ? `${text}\n${v.body.trim()}\n` : text;
}

export async function publicThing(ctx: AppContext, p: Principal, f: Found): Promise<TextThing> {
  const v = await publicView(ctx, p, f);
  const link = urlOf(ctx, v);
  return { address: v.key, version: String(v.version), text: publicText(ctx, v, await filesNamed(ctx, f)), kind: 'markdown', link, name: titledLink(v.key, v.title, link) };
}

export async function publicOutline(ctx: AppContext, p: Principal, f: Found): Promise<string> {
  const v = await publicView(ctx, p, f);
  return [
    `${v.key}: ${v.title}  version ${v.version}  ${v.kind} ${v.kindName}, its public view`,
    `${v.state} (${v.stateText}) since ${v.since}; ${v.asks === undefined ? (v.horizon ?? 'not placed') : v.open ? 'open' : 'private'}; ${askedText(v.asked)}; owner ${v.owner ?? 'none'}; worked by ${v.holders.join(', ') || 'nobody'}`,
    ...(v.approval ? [v.approval.says] : []),
    `moves open to you: ${v.moves.map(moveText).join('; ') || 'none'}`,
    `link: ${titledLink(v.key, v.title, urlOf(ctx, v))}`,
    ...(v.body ? [`body: ${v.body.length.toLocaleString('en-US')} chars`, ...headingOutline(v.body)] : []),
    `reads: ${v.key}#notes ${v.counts.notes}, #history ${v.counts.events}, #links ${v.became.length + (v.repeats ? 1 : 0)}, #files ${v.counts.files}, #stage`,
  ].join('\n');
}

/** The `#links` read: the work it became, and the request it repeats. */
export async function publicLinks(ctx: AppContext, p: Principal, f: Found): Promise<string> {
  const v = await publicView(ctx, p, f);
  return [
    `${v.key} links: ${v.became.length + (v.repeats ? 1 : 0)}`,
    ...(v.became.length ? ['Became:', ...v.became.map((w) => `  ${workLine(ctx, w)}`)] : []),
    ...(v.repeats ? ['Repeats:', `  ${workLine(ctx, v.repeats)}`] : []),
  ].join('\n');
}

export async function publicStage(ctx: AppContext, p: Principal, f: Found): Promise<string> {
  const v = await publicView(ctx, p, f);
  return `${titledLink(v.key, v.title, urlOf(ctx, v))} · ${v.asks !== undefined ? 'Request' : v.kindName}${v.type ? `, ${v.type.title}` : ''} · ${v.stateText}${v.approval ? `. ${v.approval.says}` : ''}`;
}

/** A kind's outline for a person outside its space: how a request is filed there, and the requests they may read. What the team counts and orders is its own. */
export async function filersOutline(ctx: AppContext, p: Principal, kind: KindRow, counts: Readonly<Record<string, number>>, part: string | undefined): Promise<string> {
  const def = kind.definition;
  const at = listAddress(kind.address);
  const state = def.states.find((s) => s.id === part);
  const page = await findItems(ctx, p, { kinds: [kind.address], publicly: true, ...(state ? { state: state.id } : {}), limit: 40 });
  const total = Object.values(counts).reduce((s, x) => s + x, 0);
  return [
    `${at}: ${kind.name}  ${total} item${total === 1 ? '' : 's'} you may read; you do not open its space, so ${isRequest(def) ? 'a request reads as its public view (guide#who-reads-a-request)' : 'each reads as its public view (guide#stakeholders)'}`,
    `states: ${def.states.map((s) => `${s.id} (${s.class}) ${counts[s.id] ?? 0}`).join(', ')}`,
    ...(def.types?.length ? ['types of request, by the type label (guide#types-of-request):', ...def.types.map(typeLine)] : []),
    ...(isRequest(def) ? [beforeFiling(kind.address.slice(0, kind.address.indexOf('/')))] : []),
    '',
    `items${state ? ` in ${state.id}` : ''} (${page.total}):`,
    ...page.rows.map((r) => `  ${titledLink(r.key, r.title, itemLink(ctx, r.workspace, r.key))}  ${r.state}`),
    ...(page.total > page.rows.length ? [`  ${page.total - page.rows.length} more. more: vantage_outline ${at}#<state>, or vantage_find with in: ${at}`] : []),
  ].join('\n');
}
