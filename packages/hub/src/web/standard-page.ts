/**
 * The standard that binds a space (VAN-3018): each line one sentence with
 * its binding word and the record that decided it, under its area, with
 * the scope it came from, the conflicts that hold it, and the exceptions
 * that bend it. Beside the lines: what it binds, its open conflicts, the
 * exceptions in force, and its editions.
 */
import { recordUrl } from '../decisions/read.ts';
import { calendarDay, dayOf } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { keyChip, menuButton, pageHeader, personLine, segmented } from './grammar.ts';
import { plural } from './library.ts';
import { BOTH, type StandardLine } from '../standards/model.ts';
import { WITHHELD } from '../standards/access.ts';
import { originOf, ownLine, type LineChange, type StandardModel } from './standard-data.ts';

/** The binding word as a chip: must solid, should bordered, may dashed. */
export function bindingChip(word: string): string {
  const w = word.toLowerCase();
  return `<span class="bind ${w === 'must' ? 'must' : w === 'should' ? 'should' : 'may'}">${escapeHtml(w.toUpperCase())}</span>`;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const base = (m: StandardModel): string => `/w/${encodeURIComponent(m.ws.slug)}/standard`;
const exceptionHref = (m: StandardModel, n: number): string => `${base(m)}/exceptions/${n}`;

const CHANGE_WORD: Record<LineChange['change'], string> = { added: 'Added', removed: 'Removed', changed: 'Changed' };

/** What changed between the shown edition and the one picked: each line added, removed, or changed, the old words struck through. */
function compareSection(m: StandardModel, shown: number, c: NonNullable<StandardModel['compare']>): string {
  const [from, to] = c.version < shown ? [c.version, shown] : [shown, c.version];
  const count = (k: LineChange['change']): number => c.changes.filter((x) => x.change === k).length;
  const said = c.changes.length ? (['added', 'changed', 'removed'] as const).filter((k) => count(k)).map((k) => `${count(k)} ${k}`).join(', ') : 'no line changed';
  const words = (x: { binding: string; line: string }): string => `${bindingChip(x.binding)}<span>${escapeHtml(x.line)}</span>`;
  const rows = c.changes.map((x) => `<li class="sd-cmp ${x.change}"><span class="sd-cmpw">${CHANGE_WORD[x.change]}</span><div class="sd-t">${x.before && x.change !== 'added' ? `<p class="sd-was">${words(x.before)}</p>` : ''}${x.after ? `<p>${words(x.after)}</p>` : ''}<div class="sd-meta">${keyChip(x.ref, recordUrl(x.workspace, x.ref))}</div></div></li>`).join('');
  return `<section class="sd-compare" aria-labelledby="sd-cmp-h"><h2 id="sd-cmp-h">Edition ${to} against edition ${from}<span class="ct">${escapeHtml(said)}</span><a class="btn sm" href="${escapeHtml(m.newest !== undefined ? `${base(m)}?edition=${shown}` : base(m))}">${ico('close', 14)}Close</a></h2>${rows ? `<ol>${rows}</ol>` : ''}</section>`;
}

export function standardHtml(m: StandardModel, spaceName: string): string {
  const e = m.edition;
  const propose = m.ws.role === 'author' ? `<button type="button" class="btn sm" data-create data-create-as="record" data-create-space="${escapeHtml(m.ws.slug)}">${ico('plus', 14)}Propose a line</button>` : '';
  if (!e) return `<div class="standard">${pageHeader({ tile: { form: 'standard' }, title: `The standard for ${spaceName}`, sub: [escapeHtml(m.title)], actions: propose })}<p class="none-here"><b>No edition binds ${escapeHtml(spaceName)} yet.</b> A line is the position of an accepted record; the hub publishes an edition when one reaches this space.</p></div>`;
  const lines = e.body.lines;
  const number = new Map(lines.map((l, i) => [l.ref, i + 1]));
  const origin = (l: StandardLine): string => originOf(l, m.ws.slug);
  const origins = [...new Set(lines.map(origin).filter((o) => o !== 'own'))];
  const own = lines.filter((l) => origin(l) === 'own').length;
  const count = (o: string): number => lines.filter((l) => origin(l) === o).length;
  const setter = (l: StandardLine): string => m.spaces.get(l.workspace) ?? l.workspace;
  const originName = (o: string): string => (o.startsWith('set:') ? `Set by ${m.spaces.get(o.slice(4)) ?? o.slice(4)}` : `From ${m.scopes.get(o) ?? o}`);
  const shown = m.from !== undefined ? lines.filter((l) => origin(l) === m.from) : lines;
  const at = (q: string | undefined): string => `${base(m)}${q !== undefined || m.newest !== undefined ? `?${new URLSearchParams({ ...(q !== undefined ? { from: q } : {}), ...(m.newest !== undefined ? { edition: String(e.version) } : {}) }).toString()}` : ''}`;
  const filters = origins.length ? segmented('Where lines come from', [{ label: `All ${lines.length}`, href: at(undefined), pressed: m.from === undefined }, ...(own ? [{ label: `Its own ${own}`, href: at('own'), pressed: m.from === 'own' }] : []), ...origins.map((o) => ({ label: `${originName(o)} ${count(o)}`, href: at(o), pressed: m.from === o }))]) : '';
  const conflicts = e.body.conflicts ?? [];
  const bentBy = (l: StandardLine) => e.body.exceptions.filter((x) => x.line_record === l.record);
  const lineRow = (l: StandardLine): string => {
    const n = number.get(l.ref)!;
    const against = conflicts.filter((c) => c.lines.includes(l.ref)).map((c) => {
      const other = c.lines.find((x) => x !== l.ref) ?? '';
      return `<a class="pill bad" href="/conflicts/${c.conflict}">Conflicts with line ${number.get(other) ?? other}${c.holds !== BOTH && c.holds !== l.ref ? ', held back' : ''}</a>`;
    });
    const bent = bentBy(l).map((x) => `<a class="pill warn" href="${escapeHtml(exceptionHref(m, x.exception))}">Exception ${x.exception} until ${escapeHtml(calendarDay(x.ends))}</a>`);
    const held = l.held !== undefined ? `<span class="pill">Held back until conflict ${l.held} is ruled</span>` : '';
    // A line set through a handed topic names the space that set it; on that space's own page, how far it reaches.
    const where = ownLine(l, m.ws.slug) ? escapeHtml(spaceName) : l.topic !== undefined ? `<b class="sd-by">${escapeHtml(`Set by ${setter(l)}`)}</b>` : escapeHtml(`From ${m.scopes.get(l.from) ?? l.from}`);
    const reach = l.topic !== undefined && ownLine(l, m.ws.slug) ? `<span class="pill">${escapeHtml(`Binds all of ${m.scopes.get(l.from) ?? l.from}: ${l.topic} topic`)}</span>` : '';
    return `<li class="sd-line" id="line-${n}"><span class="sd-n">${n}</span>${bindingChip(l.position.binding)}<div class="sd-t"><p>${escapeHtml(l.position.line)}</p><div class="sd-meta">${keyChip(l.ref, recordUrl(l.workspace, l.ref), { title: l.title, mark: { seal: 'accepted' } })}<span>${where}</span>${reach}<span>Binds ${escapeHtml(l.position.binds.join(', '))}</span>${against.join('')}${bent.join('')}${held}</div></div></li>`;
  };
  const byArea = (list: readonly StandardLine[]): string[] =>
    [...new Set(list.map((l) => l.area))].map((a) => {
      const these = list.filter((l) => l.area === a);
      return `<details class="sd-area" open><summary><span class="tw" aria-hidden="true">${ico('chevron', 12)}</span><b>${escapeHtml(a)}</b><span class="ct">${plural(these.length, 'line')}</span></summary><ol>${these.map(lineRow).join('')}</ol></details>`;
    });
  // Lines another space set through a handed topic stand apart from the scope's own and inherited lines: they are that space's, binding here by the topic.
  const handed = (l: StandardLine): boolean => l.topic !== undefined && !ownLine(l, m.ws.slug);
  const bands = [...new Set(shown.filter(handed).map(origin))].map((o) => {
    const list = shown.filter((l) => origin(l) === o);
    const l0 = list[0]!;
    const by = setter(l0);
    const scope = m.scopes.get(l0.from) ?? l0.from;
    const pin = e.body.domains?.find((d) => d.topic === l0.topic && d.scope === l0.from);
    return `<section class="sd-band" aria-label="${escapeHtml(`${l0.topic} topic, set by ${by}`)}"><header><h2>${escapeHtml(cap(l0.topic!))} <span class="sd-topic">topic</span> handed to ${escapeHtml(by)}<span class="ct">${plural(list.length, 'line')}</span></h2><p>${escapeHtml(`${scope} hands its ${l0.topic} topic to ${by}. A line ${by} files under that topic binds everyone in ${scope}; its other lines bind only ${by}.${pin?.applies ? ` It applies ${pin.applies.replace(/[.\s]+$/, '')}.` : ''}`)}</p></header>${byArea(list).join('')}</section>`;
  });
  // Domain lines first, by domain, with when each applies; then the house lines by area (VAN-3092).
  const groups = [...bands, ...byArea(shown.filter((l) => !handed(l)))];
  const steward = e.manifest.steward ? personLine(e.manifest.steward) : '';
  const from = origins.filter((o) => !o.startsWith('set:'));
  const tally = [`${plural(own, 'line')} of its own`, ...(from.length ? [`${from.reduce((n, o) => n + count(o), 0)} from ${plural(from.length, 'scope')} above`] : []), ...origins.filter((o) => o.startsWith('set:')).map((o) => `${count(o)} ${originName(o).replace(/^Set/, 'set')}`)];
  const sub = [escapeHtml(m.title), escapeHtml(`Edition ${e.version}${e.publishedAt ? `, published ${calendarDay(dayOf(e.publishedAt))}` : ''}`), escapeHtml(tally.join(', ')), steward ? `Steward ${steward}` : ''];
  const others = m.editions.filter((x) => x.state === 'published' && x.version !== e.version);
  const compareHref = (v: number): string => `${base(m)}?${new URLSearchParams({ ...(m.newest !== undefined ? { edition: String(e.version) } : {}), compare: String(v) }).toString()}`;
  const compare = others.length ? menuButton({ label: 'Compare editions', ariaLabel: 'Compare this edition with another', items: others.map((x) => ({ label: `With edition ${x.version}`, href: compareHref(x.version), ...(m.compare ? { checked: m.compare.version === x.version } : {}) })) }) : '';
  const head = pageHeader({ tile: { form: 'standard' }, title: `The standard for ${spaceName}`, sub: [...sub, '<a class="link" href="/standards">Every standard</a>'], actions: `${compare}${propose}` });
  const old = m.newest !== undefined ? `<div class="banner"><span>You read edition ${e.version}. <a href="${escapeHtml(base(m))}">Edition ${m.newest}</a> is the newest.</span></div>` : '';
  const withheld = m.withheld ? `<div class="banner"><span>${escapeHtml(WITHHELD)} You read its domain lines.</span></div>` : '';
  const binds = `<section class="sd-card" aria-labelledby="sd-b"><h2 id="sd-b">Who it binds</h2><p class="sd-who"><b>${escapeHtml(spaceName)}</b><span>This space, and every agent that works in it, reads this edition before it builds.</span></p></section>`;
  const conflictCard = conflicts.length ? `<section class="sd-card bad" aria-labelledby="sd-c"><h2 id="sd-c"><span class="rc-dot bad" aria-hidden="true"></span>Open conflicts<span class="ct">${conflicts.length}</span></h2>${conflicts.map((c) => `<p>Line ${number.get(c.lines[0]) ?? c.lines[0]} and line ${number.get(c.lines[1]) ?? c.lines[1]} clash. ${c.holds === BOTH ? 'Both hold until the ruling.' : `${escapeHtml(c.holds)} holds until the ruling.`} Decided by ${c.lines.map((r) => keyChip(r, recordUrl(m.ws.slug, r))).join(' and ')}.</p><a class="btn sm" href="/conflicts/${c.conflict}">Open conflict ${c.conflict}${ico('right', 12)}</a>`).join('')}</section>` : '';
  const excCard = e.body.exceptions.length ? `<section class="sd-card" aria-labelledby="sd-e"><h2 id="sd-e">Exceptions in force<span class="ct">${e.body.exceptions.length}</span></h2><ul class="sd-list">${e.body.exceptions.map((x) => `<li>${ico('shield', 14)}<div><a href="${escapeHtml(exceptionHref(m, x.exception))}">Exception ${x.exception} to ${escapeHtml(x.line)}</a><span>Line ${number.get(x.line) ?? x.line}, ends ${escapeHtml(calendarDay(x.ends))}</span></div></li>`).join('')}</ul></section>` : '';
  const eds = m.editions.filter((x) => x.state === 'published').slice(0, 6);
  const edCard = eds.length ? `<section class="sd-card" aria-labelledby="sd-ed"><h2 id="sd-ed">Editions</h2><ul class="sd-list">${eds.map((x) => `<li><div><a href="${escapeHtml(`${base(m)}?edition=${x.version}`)}"${x.version === e.version ? ' aria-current="page"' : ''}>Edition ${x.version}</a><span>${escapeHtml(`${x.published_at ? `${calendarDay(dayOf(x.published_at))}, ` : ''}${plural(x.lines, 'line')}, ${plural(x.changes, 'change')}`)}</span></div></li>`).join('')}</ul></section>` : '';
  return `<div class="standard">${head}${old}${withheld}${m.compare ? compareSection(m, e.version, m.compare) : ''}<div class="sd-body"><div class="sd-main">${filters ? `<div class="sd-bar">${filters}</div>` : ''}${groups.join('') || '<p class="none-here">No line comes from there.</p>'}</div><aside class="sd-side" aria-label="About this standard">${binds}${conflictCard}${excCard}${edCard}</aside></div></div>`;
}
