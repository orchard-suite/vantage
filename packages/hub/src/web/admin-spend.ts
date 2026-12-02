/**
 * Agent spend at /admin/spend: what agent runs cost, month by month, then
 * one month by agent, by space, and by person, from the costs runs report
 * (admin-spend-data.ts), with each agent's budgets and what is used of
 * them, and the limits an admin keeps: the house's cap and each person's. The hub model's own tokens and limits are Model use.
 */
import type { LimitNow, Money, SpendLine, SpendView } from './admin-spend-data.ts';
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

/** What is used of a limit this month, in words, marked when it is reached. */
function usedOf(l: LimitNow | undefined, spentNow: Money | undefined): string {
  if (!l) return spentNow ? `${escapeHtml(money(spentNow))} this month, no limit` : 'No limit';
  return `<span class="${l.reached ? 'st-over' : ''}">${escapeHtml(money({ currency: l.currency, amount: l.used }))} of ${escapeHtml(money({ currency: l.currency, amount: l.amount }))} this month${l.reached ? ', reached' : ''}</span>`;
}

function limitInput(id: string, label: string, l: LimitNow | undefined, currency: string): string {
  return `<span class="st-limit"><span aria-hidden="true">${escapeHtml(l?.currency ?? currency)}</span><input class="field" type="number" min="1" step="1" inputmode="decimal" data-limit="${escapeHtml(id)}" data-currency="${escapeHtml(l?.currency ?? currency)}" value="${l ? l.amount : ''}" placeholder="No limit" aria-label="${escapeHtml(label)}"></span>`;
}

/** The house's cap and each person's limit, to read and to change; a run past one stops where its agent's own budget stops it. */
function limitsSection(m: AdminSpendModel, currency: string): string {
  const L = m.spend.limits;
  const spentBy = new Map(m.spend.byPerson.map((x) => [x.id, x] as const));
  const houseNow = currency ? m.spend.months.find((x) => x.month === m.spend.month)?.spent.find((s) => s.currency === currency) : undefined;
  const house = `<div class="st-row"><div class="st-lab"><b>House cap</b><small>Every agent together, each month. At the cap, an agent is given no more work and a claim is refused until the month turns.</small><small>${usedOf(L.house, houseNow)}.</small></div><div class="st-ctl">${limitInput('house', 'House cap a month', L.house, currency)}</div></div>`;
  const rows = L.people.map((x) => {
    const own = spentBy.get(x.id);
    return `<div class="st-tr"><div class="st-td">${personFace(x.name, 'lg')}<span class="st-who"><b>${escapeHtml(nameOf(x.name))}</b><small>${usedOf(x.limit, own ? { currency: own.currency, amount: own.amount } : undefined)}</small></span></div><div class="st-td end">${limitInput(x.id, `Limit for ${nameOf(x.name)} a month`, x.limit, currency)}</div></div>`;
  });
  const people = rows.length ? `<div class="st-tbl" style="--cols:minmax(0,1fr) 180px">${rows.join('')}</div>` : '<p class="st-note st-pad">Nobody\'s agents have run yet.</p>';
  return `<section class="st-sec st-anchor" id="limits" aria-labelledby="h-limits"><div class="st-h"><h2 id="h-limits">Limits</h2><span class="sp"></span><button class="btn primary sm" type="button" data-save-limits>Save the limits</button><p>A cap for the house and a limit for each person's agents together, a month each. Leave one empty for no limit. An agent's own budgets stay on its page.</p></div>${house}${people}</section>`;
}

/** Saves every limit on the page through the admin API, then reads the page again. */
const LIMITS_SCRIPT = `document.addEventListener('click',function(e){var b=e.target.closest('[data-save-limits]');if(!b)return;var out={people:[]};
document.querySelectorAll('[data-limit]').forEach(function(i){var v=i.value.trim(),l={amount:v===''?null:Number(v),currency:i.getAttribute('data-currency')||'USD'};if(i.getAttribute('data-limit')==='house')out.house=l;else{l.person=i.getAttribute('data-limit');out.people.push(l)}});
b.disabled=true;vtSend('PUT','/api/v1/admin/limits',out).then(function(){location.reload()}).catch(function(x){b.disabled=false;vtSay(x.message||'That did not save.')})});`;

export function adminSpendHtml(m: AdminSpendModel): string {
  const v = m.spend;
  const currency = mainCurrency(v);
  const range = segmented('Range', [6, 12].map((n) => ({ label: `${n} months`, href: `?months=${n}`, pressed: m.range === n })));
  const none = `No run in ${monthName(v.month, true)} reported what it cost.`;
  const body = `${pageHeader({ tile: { form: 'icon', icon: 'coin' }, title: 'Agent spend', sub: ['What agent runs cost, as each run reported it when it ended.', `<a class="link" href="/admin/revisions">The hub model's own use</a>`], actions: range })}
${months(m, currency)}
<p class="st-note"><b>${escapeHtml(monthName(v.month, true))}</b>${v.unpriced ? `: ${plural(v.unpriced, 'run')} ended without reporting a cost, so they are not counted.` : '.'} Pick a month above to read it.</p>
<div class="st-cols">${table('By agent', v.byAgent, (l) => agentFace(l.name, false, 'lg'), none)}${table('By space', v.bySpace, (l) => spaceTile({ slug: l.id, name: l.name }), none)}</div>
${table('By person', v.byPerson, (l) => personFace(l.name, 'lg'), none, (l) => nameOf(l.name))}
${limitsSection(m, currency ?? 'USD')}`;
  return adminPage(m, 'spend', 'Agent spend', [], body, LIMITS_SCRIPT);
}
