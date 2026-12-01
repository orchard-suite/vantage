/**
 * The Runs tab (VAN-3074): the answer `runs/<scope>` gives, drawn as one
 * lane per run over a day or a week, the items it touched as bars and the
 * releases that carried them as ticks, with earlier and later; and below
 * it, the chosen run whole, as `runs/<run>` answers it, with the runs
 * before and after. A workspace draws it on its Runs tab, a program at
 * /runs/<scope>, every workspace the reader may open at /runs/~, the
 * estate at /runs/estate, and one run at /runs/<run>. One zoom picker
 * moves between them and one switch reads everyone's runs or only the
 * reader's own (VAN-3081).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Links } from '../text/links.ts';
import { linksFor } from '../text/links.ts';
import { dayOf, whenText } from '../day.ts';
import { escapeHtml } from './html.ts';
import { eventWhat } from '../tracking/read.ts';
import { besideOf, ESTATE, MY_WORKSPACES, runsIn, runWhole, windowOf, windowPart, type RunLane, type RunsAnswer, type RunWhole, type Where, type Window } from '../tracking/runs.ts';
import { readsEstate } from '../authz.ts';
import { tookText, whoText, windowText } from '../tracking/runs-text.ts';
import { who } from './people.ts';

export interface RunsView {
  readonly answer: RunsAnswer;
  readonly chosen: RunWhole | null;
  readonly links: Links;
  /** Whether the reader may zoom out to the estate: an org admin or an org reader. */
  readonly estate: boolean;
}

/** The place a zoom picker offers first, beside your workspaces and the estate: the workspace or scope the page is about. */
export interface Here {
  readonly label: string;
  readonly base: string;
}

/** The lanes for a window, and the run the reader chose, or the newest. */
export async function runsView(ctx: AppContext, p: Principal, where: Where, q: { w?: string | undefined; run?: string | undefined; after?: string | undefined }): Promise<RunsView> {
  const window = windowOf(q.w || undefined);
  const answer = await runsIn(ctx, p, where, window);
  const pick = q.run ?? answer.lanes[0]?.id;
  const after = q.after !== undefined && /^\d+$/.test(q.after) ? Number(q.after) : undefined;
  const chosen = pick ? await runWhole(ctx, p, pick, { within: where, mine: window.mine, ...(after !== undefined ? { after } : {}) }).catch(() => null) : null;
  const keys = [...answer.lanes.flatMap((l) => l.bars.map((b) => b.key)), ...(chosen ? [...chosen.items.map((i) => i.key), ...chosen.filed.map((f) => f.key), ...chosen.events.map((e) => e.key), ...(chosen.handout?.items ?? [])] : [])];
  return { answer, chosen, links: await linksFor(ctx, p, keys), estate: readsEstate(p) };
}

/** The address of this view with a window and a run. */
type Href = (w: string, run?: string, after?: number) => string;

/** A query string's form of the view, on a base that has its own query or none. */
export function hrefOn(base: string): Href {
  return (w, run, after) => `${base}${base.includes('?') ? '&' : '?'}w=${encodeURIComponent(w)}${run ? `&run=${encodeURIComponent(run)}` : ''}${after !== undefined ? `&after=${after}` : ''}`;
}

const keyLink = (links: Links, key: string): string => {
  const l = links.get(key);
  return l ? `<a href="${escapeHtml(l.url)}" title="${escapeHtml(l.title)}">${escapeHtml(key)}</a>` : escapeHtml(key);
};

/** The time of day alone, for a lane's or a feed's line: 7:39 PM CST. */
const clock = (at: string): string => whenText(at).split(', ').pop() ?? '';

/** The stretch of time the lanes draw: a week whole, or the hours of a day its runs acted in, an hour either side and three at least. */
interface Frame {
  readonly span: Window['span'];
  readonly from: number;
  readonly to: number;
}

const HOUR = 3_600_000;

function frameOf(w: Window, lanes: readonly RunLane[]): Frame {
  if (w.span === 'week' || !lanes.length) return { span: w.span, from: +w.from, to: +w.to };
  const times = lanes.flatMap((l) => [...l.bars.flatMap((b) => [Date.parse(b.from), Date.parse(b.to)]), ...l.releases.map((r) => Date.parse(r.at))]);
  let from = Math.max(+w.from, +w.from + Math.floor((Math.min(...times) - +w.from) / HOUR) * HOUR - HOUR);
  let to = Math.min(+w.to, +w.from + Math.ceil((Math.max(...times) - +w.from) / HOUR) * HOUR + HOUR);
  while (to - from < 3 * HOUR) {
    if (to < +w.to) to += HOUR;
    else if (from > +w.from) from -= HOUR;
    else break;
  }
  return { span: w.span, from, to };
}

const pct = (at: number, f: Frame): number => Math.min(100, Math.max(0, ((at - f.from) / (f.to - f.from)) * 100));

/** The axis: up to eight marks on whole hours across a day's frame, or each day across a week. */
function axis(f: Frame): string {
  const marks: { at: number; label: string }[] = [];
  if (f.span === 'week') {
    for (let i = 0; i < 7; i++) marks.push({ at: f.from + ((f.to - f.from) * i) / 7, label: '' });
    for (const m of marks) m.label = whenText(new Date(m.at).toISOString()).split(', ').slice(0, -1).join(', ');
  } else {
    const hours = Math.round((f.to - f.from) / HOUR);
    const step = Math.max(1, Math.ceil(hours / 8));
    for (let h = 0; h < hours; h += step) {
      const at = f.from + h * HOUR;
      marks.push({ at, label: clock(new Date(at).toISOString()).replace(/ [A-Z]+[+-]?\d*$/, '').replace(':00 ', ' ') });
    }
  }
  return `<div class="runs-axis" aria-hidden="true"><span></span><div class="ticks">${marks.map((m) => `<span style="left:${pct(m.at, f).toFixed(2)}%">${escapeHtml(m.label)}</span>`).join('')}</div></div>`;
}

function lane(l: RunLane, w: Window, f: Frame, href: Href, current: boolean): string {
  const bars = l.bars
    .map((b, i) => {
      const left = pct(Date.parse(b.from), f);
      const width = Math.max(pct(Date.parse(b.to), f) - left, 0.6);
      return `<span class="rbar c${(i % 4) + 1}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${escapeHtml(`${b.key} ${b.title}, ${clock(b.from)} to ${clock(b.to)}`)}">${escapeHtml(b.key)}</span>`;
    })
    .join('');
  const ticks = l.releases.map((r) => `<i class="rel" style="left:${pct(Date.parse(r.at), f).toFixed(2)}%" title="${escapeHtml(`${r.tag} carried ${r.key}, ${clock(r.at)}`)}"></i>`).join('');
  const where = [l.client ?? l.agent, l.machine].filter(Boolean).join(' · ');
  return `<a class="run-lane" href="${escapeHtml(href(windowPart(w), l.id))}"${current ? ' aria-current="page"' : ''}><span class="n"><b>${escapeHtml(l.name)}</b><small>${escapeHtml(where || 'an agent')}</small></span><span class="run-track">${bars}${ticks}</span></a>`;
}

/** The zoom picker: the place the page is about, your workspaces, and the estate for those who read it; each keeps the window. */
function zoomHtml(v: RunsView, here: Here | undefined): string {
  const part = windowPart(v.answer.window);
  const at = v.answer.where.kind;
  const zooms = [
    ...(here ? [{ label: here.label, base: here.base, current: at === 'workspace' || at === 'scope' }] : []),
    { label: 'My workspaces', base: `/runs/${MY_WORKSPACES}`, current: at === 'mine' },
    ...(v.estate ? [{ label: 'Estate', base: `/runs/${ESTATE}`, current: at === 'estate' }] : []),
  ];
  return `<span class="seg" role="group" aria-label="Zoom">${zooms.map((z) => `<a href="${escapeHtml(hrefOn(z.base)(part))}"${z.current ? ' aria-current="page"' : ''}>${escapeHtml(z.label)}</a>`).join('')}</span>`;
}

/** The window's lanes: the zoom, whose runs, the bar to step through windows, and one lane per run. */
export function lanesHtml(v: RunsView, href: Href, here?: Here): string {
  const { answer: a } = v;
  const w = a.window;
  const beside = besideOf(w);
  const today = dayOf();
  const whose = `<span class="seg" role="group" aria-label="Whose runs"><a href="${escapeHtml(href(windowPart({ ...w, mine: true })))}"${w.mine ? ' aria-current="page"' : ''}>Mine</a><a href="${escapeHtml(href(windowPart({ ...w, mine: false })))}"${w.mine ? '' : ' aria-current="page"'}>Everyone</a></span>`;
  const bar = `<div class="runs-bar">${zoomHtml(v, here)}${whose}<span class="seg" role="group" aria-label="Span"><a href="${escapeHtml(href(windowPart({ ...w, span: 'day' })))}"${w.span === 'day' ? ' aria-current="page"' : ''}>Day</a><a href="${escapeHtml(href(windowPart({ ...w, span: 'week' })))}"${w.span === 'week' ? ' aria-current="page"' : ''}>Week</a></span><span class="sp"></span><a class="btn" href="${escapeHtml(href(beside.earlier))}">‹ Earlier</a><span class="when">${escapeHtml(windowText(a))}</span>${w.day === today && w.span === 'day' ? '' : `<a class="btn ghost" href="${escapeHtml(href(windowPart({ ...w, day: today })))}">Today</a>`}<a class="btn" href="${escapeHtml(href(beside.later))}">Later ›</a></div>`;
  const chosen = v.chosen?.id;
  const f = frameOf(w, a.lanes);
  const body = a.lanes.length ? `${axis(f)}${a.lanes.map((l) => lane(l, w, f, href, l.id === chosen)).join('')}` : `<p class="runs-empty">${w.mine ? 'None of your agent runs' : 'No agent run'} acted on items you can see in this window. Step earlier, or look at the week.</p>`;
  const more = a.more ? `<p class="runs-note">More than ${a.lanes.length} runs acted. <a href="${escapeHtml(href(a.more))}">Read on</a></p>` : '';
  return `${bar}<section class="runs-box" aria-label="Runs"><h2>Who worked what, ${escapeHtml(windowText(a))}</h2>${body}<p class="runs-note">Each row is one run: one agent session and what it was handed. Green ticks are releases. Choose a row to open it.</p>${more}</section>`;
}

/** One run whole: its hand-out, its tiles, its items, what it filed, and its events, with the runs before and after. */
export function runHtml(r: RunWhole, links: Links, href: Href, w: Pick<Window, 'span' | 'mine'>, after?: number): string {
  const step = (b: RunWhole['before'], label: string, left: boolean): string => (b ? `<a class="btn" href="${escapeHtml(href(windowPart({ ...w, day: dayOf(b.started) }), b.id))}" title="${escapeHtml(label)}">${left ? `‹ ${escapeHtml(b.name)}` : `${escapeHtml(b.name)} ›`}</a>` : '');
  const shipped = r.items.filter((i) => i.shipped).length;
  const tags = [...new Set(r.items.flatMap((i) => i.releases))];
  const h = r.handout;
  const handout = h
    ? `<div class="run-handout"><b>Handed out by ${who(h.byName)}, ${escapeHtml(whenText(h.at))}${h.from ? `, from run ${escapeHtml(h.from)}` : ''}</b><p>${escapeHtml(h.words)}</p>${h.items?.length ? `<p>Items: ${h.items.map((k) => keyLink(links, k)).join(', ')}</p>` : ''}${h.query ? `<p>Query: <code>${escapeHtml(h.query)}</code></p>` : ''}</div>`
    : '<div class="run-handout">No hand-out was kept, so this shows only what the run did.</div>';
  const tiles = `<div class="run-tiles"><div><b>${shipped} of ${r.items.length}</b><span>items shipped</span></div><div><b>${escapeHtml(tookText(Date.parse(r.last) - Date.parse(r.started)))}</b><span>in the run</span></div><div><b>${tags.length}</b><span>release${tags.length === 1 ? '' : 's'}</span></div><div><b>${r.filed.length}</b><span>items filed</span></div></div>`;
  const rows = r.items
    .map((i) => `<tr><td>${keyLink(links, i.key)}</td><td class="hide-s">${escapeHtml(i.title)}</td><td>${escapeHtml(i.size ?? 'none')}</td><td>${i.shipped ? escapeHtml(tookText(Date.parse(i.shipped) - Date.parse(i.claimed))) : `not shipped, ${escapeHtml(i.state)}`}</td><td>${escapeHtml(i.releases.join(', ') || 'none yet')}</td><td>${escapeHtml(i.proof.join('; ') || (i.summary ? 'no proof named' : 'no run record yet'))}</td></tr>`)
    .join('');
  const items = r.items.length ? `<table class="run-items"><thead><tr><th>Item</th><th class="hide-s">Title</th><th>Size</th><th>Took</th><th>Shipped in</th><th>Checked</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="runs-empty">It worked no item you can see.</p>';
  const filed = r.filed.length ? `<p>${r.filed.map((f) => keyLink(links, f.key)).join(' · ')}</p>` : '<p class="runs-empty">None.</p>';
  const startDay = dayOf(r.started);
  const feed = r.events.map((e) => `<li><time datetime="${escapeHtml(e.at)}">${escapeHtml(dayOf(e.at) === startDay ? clock(e.at) : whenText(e.at))}</time><span>${keyLink(links, e.key)} ${escapeHtml(eventWhat(e.data, e.renewals))}</span></li>`).join('');
  const more = r.next ? `<p class="runs-note"><a href="${escapeHtml(href(windowPart({ ...w, day: startDay }), r.id, r.next))}">More events</a></p>` : '';
  return `<section class="runs-box" aria-label="Run ${escapeHtml(r.name)}"><div class="run-head"><h2>${escapeHtml(r.name)}</h2><span class="pill">run ${escapeHtml(r.id.slice(0, 8))}</span><span class="sp"></span>${step(r.before, 'The run before', true)}${step(r.after, 'The run after', false)}</div><p class="run-who">${escapeHtml(whoText(r))}${r.client ? ` (${escapeHtml(r.client)})` : ''}. Started ${escapeHtml(whenText(r.started))}, last acted ${escapeHtml(whenText(r.last))}.</p>${handout}${tiles}${items}<h3 class="run-sec">Filed during the run</h3>${filed}<h3 class="run-sec">${after !== undefined ? `Events after ${after}` : `What happened (${r.total} events, claim renewals folded)`}</h3><ol class="run-feed">${feed}</ol>${more}</section>`;
}

/** The whole tab: the lanes, then the chosen run. */
export function runsHtml(v: RunsView, href: Href, o: { after?: number | undefined; here?: Here | undefined } = {}): string {
  return `${lanesHtml(v, href, o.here)}${v.chosen ? runHtml(v.chosen, v.links, href, v.answer.window, o.after) : ''}`;
}
