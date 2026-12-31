/**
 * Why an approval was asked, drawn on the Desk and on its own page. A record
 * that says it part by part gives each input as a fact, its plan thing by
 * thing, and each long value folded. When it carries a plan, the plan is the
 * card: every fact and long value folds into the plan's record, so the front
 * says only what changes. One that says it only in Markdown shows that, led
 * by the plan's counts when it carries a Terraform plan, and folded when it
 * runs long, so the acts stay near.
 */
import { stripAnsi } from '@vantage/render';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { bodyHtml } from './decisions-page.ts';
import { plannedHtml, recordHtml } from './approval-plan.ts';
import type { Planned, ReasonPart } from '../catalog/reason-parts.ts';

/** A reason longer than this many lines shows its counts and folds the rest. */
const FOLD_LINES = 12;

export interface PlanCount {
  readonly add: number;
  readonly change: number;
  readonly destroy: number;
  readonly import: number;
}

/** The counts on a Terraform plan's summary line, or nothing when the text holds no plan. */
export function planCount(text: string): PlanCount | undefined {
  const plain = stripAnsi(text);
  const m = /Plan: (?:(\d+) to import, )?(\d+) to add, (\d+) to change, (\d+) to destroy/.exec(plain);
  if (m) return { import: Number(m[1] ?? 0), add: Number(m[2]), change: Number(m[3]), destroy: Number(m[4]) };
  return /No changes\. Your infrastructure matches the configuration/.test(plain) ? { import: 0, add: 0, change: 0, destroy: 0 } : undefined;
}

function countsHtml(c: PlanCount): string {
  const n = (count: number, word: string, tone: string): string => `<span class="ap-n${count ? ` ${tone}` : ''}"><b>${count}</b> ${word}</span>`;
  const parts = [...(c.import ? [n(c.import, 'to import', 'move')] : []), n(c.add, 'to add', 'add'), n(c.change, 'to change', 'move'), n(c.destroy, 'to destroy', 'gone')];
  return `<p class="ap-plan" aria-label="What the plan changes">${parts.join('')}</p>`;
}

/** The reason as HTML: the plan's counts first, and the whole text folded when it is long. */
export function reasonHtml(id: string, reason: string): string {
  const plan = planCount(reason);
  const body = `<div class="ap-body">${bodyHtml(id, reason, new Map())}</div>`;
  const lines = reason.split('\n').length;
  if (lines <= FOLD_LINES) return `${plan ? countsHtml(plan) : ''}${body}`;
  const what = plan ? 'the whole plan' : 'all of it';
  return `${plan ? countsHtml(plan) : ''}<details class="ap-fold"><summary>${ico('right', 12)}<span>${escapeHtml(`Show ${what}`)}</span><small>${lines} lines</small></summary>${body}</details>`;
}

/** Why, as the page draws it: the facts for the front, the rest as HTML, and where a plan lands. */
export interface Why {
  readonly facts: readonly [string, string][];
  readonly html: string | null;
  /** Set when a plan leads the card: its record holds every fact, and it draws as its own panel. */
  readonly planned?: true;
  readonly where?: { readonly name: string; readonly live: boolean };
}

/** A value of several lines as a code block, open when short and folded under its title when long. */
function blockHtml(id: string, title: string, text: string): string {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  const body = `<div class="ap-body">${bodyHtml(id, `${fence}\n${text}\n${fence}`, new Map())}</div>`;
  const lines = text.split('\n').length;
  if (lines <= FOLD_LINES) return `<p class="ap-block-t">${escapeHtml(title)}</p>${body}`;
  const named = title ? `${title[0]!.toLowerCase()}${title.slice(1)}` : 'all of it';
  return `<details class="ap-fold"><summary>${ico('right', 12)}<span>${escapeHtml(`Show ${named}`)}</span><small>${lines} lines</small></summary>${body}</details>`;
}

/** How many things of each type a plan touches, most first: "azurerm_role_assignment 2 · azurerm_role_definition 1". */
function typesOf(p: Planned): string {
  const by = new Map<string, number>();
  for (const i of p.items) if (i.kind) by.set(i.kind, (by.get(i.kind) ?? 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join(' · ');
}

const factsHtml = (facts: readonly [string, string][]): string => (facts.length ? `<dl class="ap-rec-facts">${facts.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>` : '');

/**
 * Why an approval was asked, from its parts when it has them, else from its
 * Markdown reason. `own` is what the card itself knows (its type, who asked):
 * on the front beside the inputs, or in the plan's record when a plan leads.
 * `saysWhy: false` leaves the plan's own reason out, for a page that says it.
 */
export function whyOf(id: string, a: { readonly reason?: string | undefined; readonly parts?: readonly ReasonPart[] | undefined }, own: readonly [string, string][] = [], o: { readonly saysWhy?: boolean } = {}): Why {
  if (!a.parts) return { facts: [...own], html: a.reason ? reasonHtml(id, a.reason) : null };
  const planned = a.parts.find((p): p is { title: string; planned: Planned } => typeof p === 'object' && 'planned' in p)?.planned;
  const facts: [string, string][] = [...own];
  const lines: string[] = [];
  const blocks: string[] = [];
  const inOrder: string[] = [];
  a.parts.forEach((p, i) => {
    if (typeof p === 'string') {
      const h = `<p class="ap-line">${escapeHtml(p)}</p>`;
      lines.push(h);
      inOrder.push(h);
    } else if ('value' in p) facts.push([p.title, p.value]);
    else if ('text' in p) {
      const h = blockHtml(`${id}-${i}`, p.title, p.text);
      blocks.push(h);
      inOrder.push(h);
    }
  });
  if (!planned) return { facts, html: inOrder.length ? inOrder.join('') : null };
  const types = typesOf(planned);
  const record = recordHtml(`${factsHtml([...facts, ...(types ? [['Types', types] as [string, string]] : [])])}${blocks.join('')}`);
  return { facts: [], html: `${lines.join('')}${plannedHtml(planned, record, o.saysWhy ?? true)}`, planned: true, ...(planned.where ? { where: { name: planned.where.name, live: planned.where.live === true } } : {}) };
}
