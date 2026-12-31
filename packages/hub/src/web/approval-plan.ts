/**
 * What an approval's run plans to change, drawn: the sentence that says it,
 * a bar of how it splits with its key, and its changes in groups, riskiest
 * first, then the edits that bring them about. A plan said in plain words reads as sentences, each naming who,
 * what they may do, and on what, with each thing's picture; any other reads
 * by its names. A line opens to its full name and the backend's own text of
 * it. Each group shows its first few and folds the rest. Each act is a sign
 * and a word, never its colour alone. What proves the plan folds under it
 * into one record.
 */
import { FileIconSource, stripAnsi } from '@vantage/render';
import type { Planned, PlannedAct, PlannedItem, PlannedThing } from '../catalog/reason-parts.ts';
import { plainWords, plannedCounts, plannedGroups, plannedText, plannedWho, underTitle, type PlannedGroup } from '../catalog/planned-words.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';

/** How many lines a group shows before the rest fold. */
const FIRST = 5;

const ACT: Record<PlannedAct, { readonly sign: string; readonly word: string; readonly tone: string }> = {
  remove: { sign: '−', word: 'remove', tone: 'gone' },
  replace: { sign: '±', word: 'replace', tone: 'move' },
  change: { sign: '~', word: 'change', tone: 'edit' },
  add: { sign: '+', word: 'add', tone: 'add' },
  import: { sign: '⇣', word: 'take in', tone: 'in' },
};

const GROUP: Record<PlannedGroup, string> = { removed: 'Removed', replaced: 'Destroyed and made again', lost: 'Access taken away', given: 'Access given', changed: 'Changed in place', made: 'New things', taken: 'Taken in' };
/** A plan without plain words is read a group an act. */
const ACT_GROUP: Record<PlannedAct, string> = { remove: 'Removed', replace: 'Destroyed and made again', change: 'Changed in place', add: 'Added', import: 'Taken in' };
const HOW = { added: 'added', removed: 'removed', changed: 'changed', later: 'known after it runs', replaces: 'forces replacement' } as const;

const num = (n: number): string => n.toLocaleString('en-US');

/** The catalog's icon names as this hub's packs hold them: `azure_key_vaults` is `azure/key-vaults`; a concept is a generic icon. */
const CONCEPT: Record<string, string> = { person: 'user', team: 'users', fingerprint: 'identity', role: 'identity', secret: 'key', vault: 'key', repository: 'repo', environment: 'layers', storage: 'storage', database: 'database', cluster: 'cluster' };
const icons = new FileIconSource();
const drawn = new Map<string, string>();

/** A thing's picture as inline SVG; a name the packs lack is a box. */
function iconSvg(name: string | undefined): string {
  const key = name ?? '';
  const got = drawn.get(key);
  if (got) return got;
  const id = !name ? 'generic/box' : name.startsWith('azure_') ? `azure/${name.slice(6).replace(/_/g, '-')}` : `generic/${CONCEPT[name] ?? name.replace(/_/g, '-')}`;
  const svg = (icons.get(id) ?? icons.get('generic/box') ?? '').replace('<svg ', '<svg class="ap-ico" aria-hidden="true" ');
  drawn.set(key, svg);
  return svg;
}

/** A thing as a chip: its picture and title, and its id, or why it has no name, under the title. */
function thing(t: PlannedThing): string {
  const under = underTitle(t);
  const line = under ? `<span class="ap-id${t.unnamed ? ' un' : ''}">${escapeHtml(under)}</span>` : '';
  return `<span class="ap-thing${under ? ' two' : ''}"${t.about ? ` title="${escapeHtml(t.about)}"` : ''}>${iconSvg(t.icon)}<span class="ap-tt">${escapeHtml(t.title)}</span>${line}</span>`;
}

const thingOf = (i: PlannedItem): PlannedThing => ({ title: i.title ?? i.name, ...(i.icon ? { icon: i.icon } : {}), ...((i.about ?? i.kind) ? { about: (i.about ?? i.kind)! } : {}) });
const partName = (p: { readonly name: string; readonly title?: string | undefined }): string => p.title ?? p.name;
const quiet = (s: string): string => ` <span class="ap-q">${escapeHtml(s)}</span>`;

/** One change in words, with the things it touches as chips. */
function sentence(i: PlannedItem, plain: boolean): string {
  if (!plain) return `<span class="ap-tf">${escapeHtml(i.name)}</span>`;
  const a = i.access;
  if (a) {
    const gone = i.act === 'remove';
    return `${thing(a.who)} <span class="${gone ? 'ap-t-gone' : 'ap-v'}">${gone ? 'can no longer' : 'can'} ${escapeHtml(a.can)}</span> ${thing(a.on)}${a.in ? ` in ${escapeHtml(a.in)}` : ''}${a.wide ? ` <span class="ap-wide">⚠ ${escapeHtml(a.wide)}</span>` : ''}`;
  }
  const t = thing(thingOf(i));
  if (i.act === 'replace') {
    const why = (i.parts ?? []).filter((p) => p.how === 'replaces');
    return `${t} <span class="ap-t-move">is destroyed and made again</span>${why.length ? quiet(`because ${why.map(partName).join(', ')} change${why.length === 1 ? 's' : ''}`) : ''}`;
  }
  if (i.act === 'change') {
    const valued = (i.parts ?? []).filter((p) => p.was !== undefined || p.now !== undefined);
    if (valued.length) return `${t} ${valued.map((p) => `<span class="ap-v">${escapeHtml(partName(p))}</span> <s class="ap-was">${escapeHtml(p.was ?? 'nothing')}</s> → ${escapeHtml(p.now ?? 'nothing')}`).join(', ')}`;
    return `${t} <span class="ap-v">is changed</span>${i.parts?.length ? quiet(i.parts.map(partName).join(', ')) : ''}`;
  }
  const verb = { add: 'is made', remove: 'is removed', import: 'is taken in' }[i.act];
  return `${t} <span class="ap-v">${verb}</span>${(i.about ?? i.kind) ? quiet((i.about ?? i.kind)!) : ''}`;
}

/** The backend's name shown at a line's end: the grant's role, or what happens to the thing, or its type. */
function tagOf(i: PlannedItem, plain: boolean): string | undefined {
  if (!plain) return i.kind;
  if (i.access) return i.access.role ?? i.kind;
  return i.act === 'replace' ? 'replaced' : i.act === 'remove' ? 'removed' : i.act === 'change' ? 'in place' : i.kind;
}

/** The backend's own text of a change, each line coloured by the sign it starts with. */
function codeHtml(text: string): string {
  return stripAnsi(text)
    .split('\n')
    .map((l) => {
      const t = l.trimStart();
      const tone = t.startsWith('+') ? 'add' : t.startsWith('-') ? 'gone' : t.startsWith('~') ? 'edit' : t.startsWith('#') ? 'q' : '';
      return tone ? `<span class="${tone}">${escapeHtml(l)}</span>` : escapeHtml(l);
    })
    .join('\n');
}

/** One change: its sign, its sentence, and its tag; it opens to its full name and its text, or its parts. */
function line(i: PlannedItem, plain: boolean): string {
  const a = ACT[i.act];
  const tag = tagOf(i, plain);
  const head = `<span class="ap-sign ${a.tone}" aria-label="${a.word}"><span aria-hidden="true">${a.sign}</span></span><span class="ap-say">${sentence(i, plain)}${i.detail ? `<span class="ap-det">${escapeHtml(i.detail)}</span>` : ''}</span>${tag ? `<span class="ap-tag">${escapeHtml(tag)}</span>` : ''}`;
  const parts = i.parts?.length ? `<ul class="ap-parts" aria-label="Parts that move">${i.parts.map((p) => `<li${p.how === 'replaces' ? ' class="gone"' : ''}>${escapeHtml(p.name)}${p.how ? ` <small>${HOW[p.how]}</small>` : ''}</li>`).join('')}</ul>` : '';
  const body = i.code ? `<pre class="ap-code">${codeHtml(i.code)}</pre>` : parts;
  return `<li><details><summary class="ap-row">${head}</summary><div class="ap-open"><p class="ap-addr">${escapeHtml(i.kind ? `${i.kind}.${i.name}` : i.name)}</p>${body}</div></details></li>`;
}

function group(title: string, items: readonly PlannedItem[], plain: boolean): string {
  const list = (some: readonly PlannedItem[]): string => `<ul class="ap-lines">${some.map((i) => line(i, plain)).join('')}</ul>`;
  const rest = items.length > FIRST ? `<details class="ap-more"><summary>${escapeHtml(`Show the other ${num(items.length - FIRST)}`)}</summary>${list(items.slice(FIRST))}</details>` : '';
  return `<section class="ap-group" aria-label="${escapeHtml(`${title} ${num(items.length)}`)}"><h4>${escapeHtml(title)} <span>${num(items.length)}</span></h4>${list(items.slice(0, FIRST))}${rest}</section>`;
}

function bar(counts: readonly [PlannedAct, number][]): string {
  const spans = counts.map(([act, n]) => `<span class="${ACT[act].tone}" style="flex-grow:${n}"></span>`).join('');
  const key = counts.map(([act, n]) => `<span><b aria-hidden="true">${ACT[act].sign}</b> ${num(n)} ${ACT[act].word}</span>`).join('');
  return `<div class="ap-bar-w"><div class="ap-bar" aria-hidden="true">${spans}</div><p class="ap-key">${key}</p></div>`;
}

/** The edits that bring a plan about: its cause, apart from what it changes and never counted with it. Each opens to its own diff. */
function behind(edits: NonNullable<Planned['edits']>): string {
  const title = edits.length === 1 ? 'The edit behind it' : 'The edits behind it';
  const rows = edits.map((e) => {
    const says = `<span class="ap-say"><b>${escapeHtml(e.title)}</b>${e.says ? `: ${escapeHtml(e.says)}` : ''}</span>`;
    return e.code ? `<li><details><summary class="ap-row edit">${ico('right', 14)}${says}</summary><div class="ap-open"><pre class="ap-code">${diffHtml(e.code)}</pre></div></details></li>` : `<li><div class="ap-row edit">${says}</div></li>`;
  });
  return `<section class="ap-group" aria-label="${title}"><h4>${title}</h4><ul class="ap-lines">${rows.join('')}</ul></section>`;
}

/** A diff's lines, coloured by the first character alone: a list in a YAML file starts its own lines with a dash. */
const diffHtml = (text: string): string =>
  stripAnsi(text)
    .split('\n')
    .map((l) => (l.startsWith('+') ? `<span class="add">${escapeHtml(l)}</span>` : l.startsWith('-') ? `<span class="gone">${escapeHtml(l)}</span>` : escapeHtml(l)))
    .join('\n');

/** The record a plan folds: what proves it, one click away. */
export function recordHtml(inner: string): string {
  return `<details class="ap-record"><summary>${ico('right', 14)}<b>The record</b><span>Whole plan, statement, inputs, digests</span></summary><div class="ap-record-b">${inner}</div></details>`;
}

/** The plan whole: the sentence, the bar, a group a kind of change, riskiest first, and its record folded under them. Why it was asked is left out where the page says it. */
export function plannedHtml(p: Planned, record = '', saysWhy = true): string {
  const plain = plainWords(p);
  const who = plain ? plannedWho(p) : undefined;
  const under = who && underTitle(who);
  const head = `<div><p class="ap-say-all">${escapeHtml(plannedText(p))}</p>${under ? `<p class="ap-under">${escapeHtml(under)}</p>` : ''}${p.why && saysWhy ? `<p class="ap-whyfor">Why: ${escapeHtml(p.why)}</p>` : ''}</div>`;
  const counts = plannedCounts(p);
  const groups = plain ? plannedGroups(p).map(([g, items]) => group(GROUP[g], items, true)) : counts.map(([act]) => group(ACT_GROUP[act], p.items.filter((i) => i.act === act), false));
  return `<section class="ap-planned" aria-label="What it plans to change">${head}${p.items.length > 1 ? bar(counts) : ''}${groups.join('')}${p.edits?.length ? behind(p.edits) : ''}${record}</section>`;
}
