/**
 * Agent spend at /admin/spend: what agent runs cost, month by month, then
 * one month by agent, by space, and by person, from the costs runs report
 * (admin-spend-data.ts), with each agent's budgets and what is used of
 * them. The hub model's own tokens and limits are Model use.
 */
import type { Money, SpendLine, SpendView } from './admin-spend-data.ts';
import { adminPage, type AdminFrame } from './admin-kit.ts';
import { escapeHtml } from './html.ts';
import { agentFace, pageHeader, personFace, segmented } from './grammar.ts';
import { nameOf } from './people.ts';
import { plural } from './library.ts';
import { spaceTile } from './shell-panel.ts';

export interface AdminSpendModel extends AdminFrame {
  readonly spend: SpendView;
  /** How many months the trend spans. */
  readonly range: number;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (key: string, year = false): string => `${MONTH_NAMES[Number(key.slice(5, 7)) - 1] ?? key}${year ? ` ${key.slice(0, 4)}` : ''}`;

export function money(m: Money): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: m.currency, maximumFractionDigits: m.amount < 100 ? 2 : 0 }).format(m.amount);
  } catch {
    return `${m.amount.toFixed(2)} ${m.currency}`;
  }
}

/** The currency most of the money was spent in; the bars draw it, and the rest are named under them. */
function mainCurrency(v: SpendView): string | undefined {
  const sum = new Map<string, number>();
  for (const m of v.months) for (const s of m.spent) sum.set(s.currency, (sum.get(s.currency) ?? 0) + s.amount);
  return [...sum].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function months(m: AdminSpendModel, currency: string | undefined): string {
  const v = m.spend;
  const amount = (x: (typeof v.months)[number]): number => x.spent.find((s) => s.currency === currency)?.amount ?? 0;
  const top = Math.max(0, ...v.months.map(amount));
  const cols = v.months.map((x) => {
    const a = amount(x);
    const on = x.month === v.month;
    return `<div><span class="v">${currency && a ? escapeHtml(money({ currency, amount: a })) : ''}</span><a href="?months=${m.range}&amp;month=${x.month}" aria-label="${escapeHtml(`${monthName(x.month, true)}: ${currency ? money({ currency, amount: a }) : 'nothing'}, ${plural(x.runs, 'priced run')}`)}"${on ? ' aria-current="true"' : ''}><i style="height:${top ? ((a / top) * 100).toFixed(1) : '0'}%"></i></a></div>`;
  });
  const others = [...new Set(v.months.flatMap((x) => x.spent.map((s) => s.currency)))].filter((c) => c !== currency);
  const total = currency ? v.months.reduce((s, x) => s + amount(x), 0) : 0;
  return `<div class="st-panel"><h3>By month<small>${currency ? `${escapeHtml(money({ currency, amount: total }))} in ${plural(v.months.length, 'month')}` : 'No run has reported a cost yet'}</small></h3>
<div class="st-month st-month-links">${cols.join('')}</div><div class="st-mlab">${v.months.map((x) => `<span>${monthName(x.month)}</span>`).join('')}</div>${others.length ? `<p class="st-note">Runs also reported costs in ${others.map(escapeHtml).join(', ')}, listed in the tables below.</p>` : ''}</div>`;
}

function table(title: string, lines: readonly SpendLine[], face: (l: SpendLine) => string, none: string, label: (l: SpendLine) => string = (l) => l.name): string {
  const top = Math.max(0, ...lines.map((l) => l.amount));
  const rows = lines.map((l) => `<div class="st-tr"><div class="st-td">${face(l)}<span class="st-who"><b>${escapeHtml(label(l))}</b>${l.detail ? `<small>for ${escapeHtml(l.detail.split(", ").map(nameOf).join(", "))}</small>` : ''}${(l.budgets ?? []).map((b) => `<small class="${b.reached ? 'st-over' : ''}">Budget ${escapeHtml(b.text)}</small>`).join('')}</span></div><div class="st-td" data-l="Spent"><span class="st-num">${escapeHtml(money(l))}</span><span class="st-meter" aria-hidden="true"><i style="width:${top ? ((l.amount / top) * 100).toFixed(1) : '0'}%"></i></span></div><div class="st-td" data-l="Runs">${plural(l.runs, 'run')}</div></div>`);
  return `<div class="st-stack"><h2 class="st-hsec">${title}</h2>${rows.length ? `<div class="st-tbl" style="--cols:minmax(0,1.4fr) minmax(0,1.2fr) 80px"><div class="st-tr h"><span>${title.slice(3, 4).toUpperCase()}${title.slice(4)}</span><span>Spent</span><span>Runs</span></div>${rows.join('')}</div>` : `<p class="st-note">${none}</p>`}</div>`;
}

export function adminSpendHtml(m: AdminSpendModel): string {
  const v = m.spend;
  const currency = mainCurrency(v);
  const range = segmented('Range', [6, 12].map((n) => ({ label: `${n} months`, href: `?months=${n}`, pressed: m.range === n })));
  const none = `No run in ${monthName(v.month, true)} reported what it cost.`;
  const body = `${pageHeader({ tile: { form: 'icon', icon: 'coin' }, title: 'Agent spend', sub: ['What agent runs cost, as each run reported it when it ended.', `<a class="link" href="/admin/revisions">The hub model's own use</a>`], actions: range })}
${months(m, currency)}
<p class="st-note"><b>${escapeHtml(monthName(v.month, true))}</b>${v.unpriced ? `: ${plural(v.unpriced, 'run')} ended without reporting a cost, so they are not counted.` : '.'} Pick a month above to read it.</p>
<div class="st-cols">${table('By agent', v.byAgent, (l) => agentFace(l.name, false, 'lg'), none)}${table('By space', v.bySpace, (l) => spaceTile({ slug: l.id, name: l.name }), none)}</div>
${table('By person', v.byPerson, (l) => personFace(l.name, 'lg'), none, (l) => nameOf(l.name))}`;
  return adminPage(m, 'spend', 'Agent spend', [], body);
}
