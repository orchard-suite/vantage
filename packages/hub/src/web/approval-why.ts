/**
 * Why an approval was asked, drawn on the Desk and on its own page: the
 * reason's Markdown, led by the plan's counts when the reason carries a
 * Terraform plan, and folded when it runs long, so the acts stay near.
 */
import { stripAnsi } from '@vantage/render';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { bodyHtml } from './decisions-page.ts';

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
