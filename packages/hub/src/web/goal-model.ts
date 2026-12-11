/**
 * A goal's section of its item page as the app draws it (VAN-3085,
 * VAN-3105): its two parts and where they come from, its numbers, both
 * parts over time, the fields to measure and attest it, its owner's
 * attestations, its children by share, and what works toward it. Words a
 * helper the browser cannot run would say come laid out here.
 */
import type { GoalView } from '../tracking/goal.ts';
import type { Parts, PartsPoint } from '../tracking/goal-parts.ts';
import { valueText } from '../tracking/goal.ts';
import { paceMark, type PaceMark } from '../tracking/goal-pace.ts';
import type { Confidence } from '../tracking/goal-owner.ts';
import { itemUrl } from './work-views.ts';
import type { GoalPage } from './goal-view.ts';
import { lineModel, type LineModel } from './goal-line-model.ts';

const BASIS: Record<GoalView['basis'], string> = { measure: 'by its measure', children: "by its children and its owner's own work, by share", toward: 'by the work toward it', none: 'nothing measures it yet' };

export interface GoalRef {
  readonly key: string;
  readonly title: string;
  /** Its page; absent for one the reader may not open. */
  readonly url?: string;
  readonly share?: number;
}

export interface GoalModel {
  readonly key: string;
  readonly api: string;
  readonly parts: Parts;
  /** How much of its own period has passed, 0 to 1, and its period in words (VAN-3159); absent for a goal with no period. */
  readonly pace?: PaceMark & { readonly period: string };
  readonly basis: string;
  /** How sure its owner is of it, the day they said it, and why (VAN-3161). */
  readonly confidence?: { readonly level: Confidence; readonly day: string; readonly note?: string };
  /** Part of these goals, each with its share of it. */
  readonly up: readonly GoalRef[];
  /** Its line of sight (VAN-2035): each line from a top goal down to it, and the goals beside each one. */
  readonly line?: LineModel;
  /** Every goal of its year, on its space's goals page. */
  readonly year?: { readonly year: string; readonly href: string };
  /** Its baseline, now, and target, while it has a target or a value. */
  readonly tiles?: readonly { readonly label: string; readonly value?: string }[];
  readonly history: readonly PartsPoint[];
  /** For a person who writes a goal measured by hand: what the value field asks. */
  readonly measure?: string;
  /** The reader is its owner, by their own hand: they may attest points and say how sure they are. */
  readonly attests: boolean;
  /** Where a goal read from a source gets its value. */
  readonly source?: string;
  readonly weights?: string;
  readonly category?: string;
  readonly vouched?: { readonly points: number; readonly rows: readonly { readonly day: string; readonly points: number; readonly note: string }[] };
  readonly children?: { readonly rolled?: number; /** Children in a protected area the reader is not cleared for: counted, never named (VAN-2035). */ readonly hidden?: number; readonly own?: { readonly share?: number; readonly parts: Parts }; readonly rows: readonly (GoalRef & { readonly parts: Parts })[] };
  readonly toward?: { readonly total: number; readonly done: number };
}

/** A goal's section, laid out for the app. */
export function goalModel(key: string, g: GoalView, page: GoalPage, workspace: string, title = key): GoalModel {
  const m = g.measure;
  const tile = (label: string, v: number | undefined): { label: string; value?: string } => ({ label, ...(v === undefined ? {} : { value: valueText(v, m.unit) }) });
  const year = g.period?.end.slice(0, 4);
  const mark = paceMark(g);
  const parts = (p: { readonly attributed?: number; readonly attested: number }): Parts => ({ ...(p.attributed !== undefined ? { attributed: p.attributed } : {}), attested: p.attested });
  const line = page.sight ? lineModel(page.sight, { title, parts: parts(g), pace: mark }) : undefined;
  return {
    key,
    api: `/api/v1/items/${encodeURIComponent(key)}`,
    parts: parts(g),
    ...(mark && g.period ? { pace: { ...mark, period: `${g.period.start} to ${g.period.end}` } } : {}),
    basis: BASIS[g.basis],
    ...(g.confidence ? { confidence: { level: g.confidence.level, day: g.confidence.at.slice(0, 10), ...(g.confidence.note ? { note: g.confidence.note } : {}) } } : {}),
    ...(line ? { line } : {}),
    up: g.parents.map((x) => ({ key: x.key, title: x.title, url: itemUrl(x.workspace, x.key), ...(x.share !== undefined ? { share: x.share } : {}) })),
    ...(year ? { year: { year, href: `/w/${encodeURIComponent(workspace)}/goals?year=${year}` } } : {}),
    ...(m.target !== undefined || m.current !== undefined ? { tiles: [tile('Baseline', m.baseline), tile(g.own ? "Owner's own, now" : 'Now', m.current), tile('Target', m.target)] } : {}),
    history: page.history,
    ...(page.author && m.how === 'manual' ? { measure: `${g.own ? 'Your own work now' : 'Value now'}${m.unit ? ` (${m.unit})` : ''}` } : {}),
    attests: page.attests,
    ...(m.how === 'source' ? { source: `Updated from ${m.reads ?? 'its source'} each time its connector runs.` } : {}),
    ...(g.weights ? { weights: g.weights } : {}),
    ...(g.category ? { category: g.category } : {}),
    ...(page.attestations.length ? { vouched: { points: g.attestations.points, rows: page.attestations.map((x) => ({ day: x.at.slice(0, 10), points: x.points, note: x.note ?? '' })) } } : {}),
    ...(g.children.total
      ? {
          children: {
            ...(g.children.rolled !== undefined ? { rolled: g.children.rolled } : {}),
            ...(g.children.hidden ? { hidden: g.children.hidden } : {}),
            ...(g.own ? { own: { ...(g.own.share !== undefined ? { share: g.own.share } : {}), parts: { ...(g.own.progress !== undefined ? { attributed: g.own.progress } : {}), attested: 0 } } } : {}),
            rows: g.children.rows.map((c) => ({ key: c.key, title: c.title, ...(c.closed ? {} : { url: itemUrl(c.workspace, c.key) }), ...(c.share !== undefined ? { share: c.share } : {}), parts: parts(c) })),
          },
        }
      : {}),
    ...(g.toward.total ? { toward: { total: g.toward.total, done: g.toward.done } } : {}),
  };
}
