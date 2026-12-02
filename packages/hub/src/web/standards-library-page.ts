/**
 * Two pages every signed-in person reads (VAN-3093): the standards
 * library at /standards, every scope with the lines that bind it, and one
 * scope's lines with why each binds there and every scope it reaches; and
 * a department's front page at /scopes/<scope>: its domain lines, its
 * people, its programs, and the names of its workspaces.
 */
import type { FrontPage } from '../scopes/homes.ts';
import type { LibraryPage, LibraryScope } from '../standards/library.ts';
import { WITHHELD } from '../standards/access.ts';
import { domainText } from '../standards/text.ts';
import { escapeHtml } from './html.ts';
import { pageHeader, personLine } from './grammar.ts';
import { plural } from './library.ts';
import { bindingChip } from './standard-page.ts';

const libHref = (key: string): string => `/standards/${encodeURIComponent(key)}`;
const WHY: Readonly<Record<string, string>> = { own: 'Its own', inherited: 'Inherited', domain: 'By domain' };

function scopeList(index: readonly LibraryScope[], at?: string): string {
  const rows = index.map((s) => `<li style="--d:${s.depth}"><a class="link" href="${escapeHtml(libHref(s.key))}"${s.key === at ? ' aria-current="page"' : ''}><b>${escapeHtml(s.name)}</b></a><span class="pill">${escapeHtml(s.kind)}</span><span class="gov-sets">${escapeHtml(plural(s.lines, 'line'))}${s.withheld ? ', and house lines for its members' : ''}</span>${s.home ? `<a class="link gov-sets" href="/scopes/${encodeURIComponent(s.key)}">Front page</a>` : ''}</li>`);
  return `<ul class="gov-tree lib-tree">${rows.join('')}</ul>`;
}

function linesOf(page: LibraryPage): string {
  if (!page.lines.length) return `<p class="none-line">No line you may read binds ${escapeHtml(page.scope.name)}.</p>`;
  const row = (l: LibraryPage['lines'][number]): string =>
    `<li class="sd-line"><span class="sd-n"></span>${bindingChip(l.binding)}<div class="sd-t"><p>${escapeHtml(l.line)}</p><div class="sd-meta"><b>${escapeHtml(l.ref)}</b><span>${escapeHtml(l.title)}</span><span class="pill${l.why === 'domain' ? ' info' : ''}">${escapeHtml(WHY[l.why]!)}</span><span>${escapeHtml(l.how)}</span>${l.exceptions ? `<span class="pill warn">${escapeHtml(plural(l.exceptions, 'exception'))}</span>` : ''}</div><p class="sd-reach">${escapeHtml(`Reaches ${l.reaches.join(', ') || 'only here'}.`)}</p></div></li>`;
  const domain = page.domains.map((d) => {
    const list = page.lines.filter((l) => l.topic === d.topic);
    return list.length ? `<section class="sd-area"><h3>Domain: ${escapeHtml(d.topic)}</h3><p class="sd-domain">${escapeHtml(domainText(d))}</p><ol>${list.map(row).join('')}</ol></section>` : '';
  });
  const house = page.lines.filter((l) => l.topic === undefined);
  return `${domain.join('')}${house.length ? `<section class="sd-area"><h3>House lines</h3><ol>${house.map(row).join('')}</ol></section>` : ''}`;
}

export function libraryHtml(index: readonly LibraryScope[], page?: LibraryPage): string {
  const head = pageHeader({ tile: { form: 'standard' }, title: page ? `Standards: ${page.scope.name}` : 'Standards library', sub: [page ? escapeHtml(`${page.scope.kind}${page.edition ? `, edition ${page.edition}` : ', no edition yet'}`) : 'Every scope and the lines that bind it.'] });
  const withheld = page?.withheld ? `<div class="banner"><span>${escapeHtml(WITHHELD)}</span></div>` : '';
  const main = page ? linesOf(page) : '<p class="sec-note">Pick a scope to read each line that binds it, why, and every scope it reaches.</p>';
  return `<div class="standard library">${head}${withheld}<div class="sd-body"><div class="sd-main">${main}</div><aside class="sd-side" aria-label="Scopes"><section class="sd-card"><h2>Scopes</h2>${scopeList(index, page?.scope.key)}</section></aside></div></div>`;
}

export function frontHtml(f: FrontPage): string {
  const home = f.home.opens ? `<a class="btn sm" href="/w/${encodeURIComponent(f.home.slug)}">Open ${escapeHtml(f.home.name)}</a>` : '';
  const head = pageHeader({ tile: { form: 'icon', icon: 'org' }, title: f.scope.name, sub: [escapeHtml(f.scope.kind), f.scope.steward ? `Steward ${personLine(f.scope.steward)}` : '', `<a class="link" href="${escapeHtml(libHref(f.scope.id))}">Its standard in the library</a>`], actions: home });
  const domains = f.domains.length
    ? f.domains.map((d) => `<section class="sd-area"><h3>Domain: ${escapeHtml(d.pin.topic)}</h3><p class="sd-domain">${escapeHtml(domainText(d.pin))}</p><ol>${d.lines.map((l) => `<li class="sd-line"><span class="sd-n"></span>${bindingChip(l.binding)}<div class="sd-t"><p>${escapeHtml(l.line)}</p><div class="sd-meta"><b>${escapeHtml(l.ref)}</b><span>${escapeHtml(l.title)}</span></div></div></li>`).join('') || '<li class="none-line">No line yet.</li>'}</ol></section>`).join('')
    : `<p class="none-line">${escapeHtml(f.scope.name)} holds no domain yet.</p>`;
  const list = (title: string, items: readonly string[], none: string, show: (x: string) => string = escapeHtml): string => `<section class="sd-card"><h2>${escapeHtml(title)}<span class="ct">${items.length}</span></h2>${items.length ? `<ul class="sd-list">${items.map((x) => `<li><div>${show(x)}</div></li>`).join('')}</ul>` : `<p class="none-line">${escapeHtml(none)}</p>`}</section>`;
  return `<div class="standard front">${head}<div class="sd-body"><div class="sd-main"><h2 class="sec">What its domains ask of you</h2>${domains}</div><aside class="sd-side" aria-label="About ${escapeHtml(f.scope.name)}">${list('People', f.people, 'Nobody signs in through its groups yet.', personLine)}${list('Programs', f.programs, 'No program.')}${list('Workspaces', f.workspaces, 'No workspace.')}</aside></div></div>`;
}
