/**
 * What each page tells Sprout (VAN-5042 point 10), in one typed place: the
 * things on it now, and the acts Sprout may take on it. The table is typed
 * by every page's kind, so a new page brings its declaration or the build
 * fails; the chat never names a page. Where an act goes (the headings, the
 * panels) is read from the page as drawn, so a declaration says only what
 * its model knows.
 */
import type { PageActKind, PageDecl, PageThing } from '@orchard-suite/ui/sprout';
import type { View, ViewKind, ViewOf } from '../../../hub/src/web/views.ts';
import { todayAsks } from '../../../hub/src/web/today-model.ts';
import { APART, VIEWS } from '../../../hub/src/web/orchestrate-filter.ts';
import { pageHref, TAB_WORD, type OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';

type Declare<K extends ViewKind> = (view: ViewOf<K>, title: string) => PageDecl;
type Declarations = { readonly [K in ViewKind]: Declare<K> };

/** Every page Sprout can show a spot on: go to a heading, mark a passage, open a panel. */
const READS: readonly PageActKind[] = ['go', 'mark', 'panel'];

/** A page whose thing is the page itself, by its title. */
const page =
  (kind: string, acts: readonly PageActKind[] = READS) =>
  (_view: View, title: string): PageDecl => ({ things: [{ kind, title }], acts });

/** The one work list's views, by their names, to the address each opens. */
function listViews(p: OrchestratePage): Readonly<Record<string, string>> {
  const own = p.saved.map((s) => ({ id: s.slug, name: s.name }));
  return Object.fromEntries([...VIEWS.filter((v) => !v.space || p.of), ...APART, ...own].map((v) => [`View: ${v.name}`, pageHref(p.base, p.mode, { tab: 'work', view: v.id })]));
}

/** The board's filters: each menu's choices and the views, by their words, to the address each opens. */
function workFilters(view: ViewOf<'work'>): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const m of view.work.filter.menus) for (const i of m.items) out[`${m.label}: ${i.label}`] = i.href;
  for (const s of [...view.work.views.built, ...view.work.views.saved]) out[`View: ${s.text}`] = s.href;
  if (view.work.filter.clear) out['Clear filters'] = view.work.filter.clear;
  return out;
}

/** The Goals place's filters: each cut of the switch, each year, and each view, by their words, to the address each opens. */
function goalsFilters(view: ViewOf<'goals-place'>): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const c of view.cuts) out[`Whose goals: ${c.text}`] = c.href;
  for (const y of view.years) out[`Year: ${y.year}`] = y.href;
  for (const s of [...view.views.built, ...view.views.saved]) out[`View: ${s.text}`] = s.href;
  if (view.filter.clear) out['Clear filters'] = view.filter.clear;
  return out;
}

export const DECLARATIONS: Declarations = {
  desk: (v) => {
    const open = v.desk.rows.find((r) => r.id === v.open);
    const cards = v.desk.rows.slice(0, 8).map((r): PageThing => ({ kind: 'card', title: r.title, address: r.key }));
    const mine = v.requests.list?.rows.slice(0, 8).map((r): PageThing => ({ kind: 'item', title: r.title, address: r.key })) ?? [];
    return { things: [{ kind: 'desk', title: 'Inbox' }, ...mine, ...(open ? [{ kind: 'open card', title: open.title, address: open.key }] : []), ...cards].slice(0, 12), acts: READS };
  },
  today: (v) => ({ things: [{ kind: 'today', title: 'Today' }, ...todayAsks(v).map((a): PageThing => ({ kind: 'card', title: a.row.title, address: a.row.key }))].slice(0, 12), acts: READS }),
  dashboard: (v) => ({ things: [{ kind: 'dashboard', title: v.board.name, address: `${v.board.workspace}/dashboards/${v.board.slug}` }, ...v.board.widgets.flatMap((w): PageThing[] => (w.kind === 'item' && w.ref ? [{ kind: 'item', title: w.ref, address: w.ref }] : []))].slice(0, 12), acts: READS }),
  doc: (v, title) => ({ things: [{ kind: 'diagram', title, address: v.file }], acts: READS }),
  text: (v) => ({ things: [{ kind: 'document page', title: v.title, address: v.ref }], acts: READS }),
  record: (v) => ({ things: [{ kind: 'record', title: v.title, address: v.ref }], acts: READS }),
  'record-ties': (v) => ({ things: [{ kind: 'record', title: v.title, address: v.ref }], acts: READS }),
  asked: (v) => ({ things: [{ kind: 'item', title: v.ask.title, address: v.ask.key }], acts: READS }),
  item: (v) => ({ things: [{ kind: 'item', title: v.item.title, address: v.item.key }], acts: READS }),
  work: (v) => ({ things: [{ kind: 'work list', title: v.work.head.title, address: v.head.slug }], acts: ['go', 'panel', 'filter'], filters: workFilters(v) }),
  'space-work': (v) => ({ things: [{ kind: 'work list', title: `${v.head.name}: Work`, address: v.head.slug }], acts: ['go', 'panel', 'filter'], filters: listViews(v.page) }),
  bundle: (v) => ({ things: [{ kind: 'bundle', title: v.name, address: v.slug }, ...v.documents.slice(0, 8).map((d): PageThing => ({ kind: 'document', title: d.name, address: d.address }))], acts: READS }),
  'service-desk': (v) => ({ things: [{ kind: 'service desk', title: 'Desk' }, ...v.tickets.slice(0, 11).map((t): PageThing => ({ kind: 'item', title: t.title, address: t.key }))], acts: READS }),
  'desk-customers': () => ({ things: [{ kind: 'service desk', title: 'Customers' }], acts: READS }),
  'desk-customer': (v) => ({ things: [{ kind: 'customer', title: v.name }], acts: READS }),
  'desk-team': (v) => ({ things: [{ kind: 'service desk', title: `Team of ${v.space.name}`, address: v.space.slug }, ...v.rows.slice(0, 11).map((t): PageThing => ({ kind: 'item', title: t.title, address: t.key }))], acts: READS }),
  'desk-numbers': (v) => ({ things: [{ kind: 'service desk', title: v.all ? 'Numbers of every desk' : `Numbers of ${v.space.name}`, address: v.space.slug }], acts: READS }),
  'desk-person': (v) => ({ things: [{ kind: 'service desk', title: `How ${v.person.name} works ${v.space.name}`, address: v.space.slug }], acts: READS }),
  playbook: (v) => ({ things: [{ kind: 'playbook', title: `Playbook of ${v.space.name}`, address: `playbook/${v.space.slug}` }], acts: READS }),
  ticket: (v) => ({ things: [{ kind: 'item', title: v.title, address: v.key }], acts: READS }),
  stakeholder: (v) => ({ things: [{ kind: 'workspace', title: v.name, address: v.slug }], acts: READS }),
  'your-requests': (v) => ({ things: [{ kind: 'requests', title: 'Your requests', address: '@me#requests' }, ...v.rows.slice(0, 8).map((r): PageThing => ({ kind: 'item', title: r.title, address: r.key }))], acts: READS }),
  'catalog-thing': (v) => ({ things: [{ kind: v.thing.kindTitle.slice(0, 40), title: v.thing.title.slice(0, 200), ...(v.thing.href.length <= 200 ? { address: v.thing.href.slice(1) } : {}) }, ...v.items.rows.slice(0, 10).map((r): PageThing => ({ kind: 'item', title: r.title, address: r.key }))], acts: READS }),
  library: page('library'),
  search: page('search'),
  room: page('workspace'),
  people: page('people'),
  'space-activity': page('activity'),
  person: page('person'),
  badges: page('badges'),
  guide: (v) => ({ things: [{ kind: 'guide page', title: v.page?.title ?? v.name, address: v.page ? `${v.address}/${v.page.id}` : v.address }], acts: READS }),
  'guide-cover': (v) => ({ things: [{ kind: 'guide of a program', title: v.head.name, ...(v.cover.guide ? { address: v.cover.guide.address } : {}) }], acts: READS }),
  'space-empty': page('workspace'),
  journal: page('journal'),
  analytics: page('analytics'),
  friction: page('friction'),
  query: page('query'),
  request: page('request'),
  approval: page('approval'),
  plan: page('plan'),
  parts: page('parts'),
  map: (v) => {
    const { tab, plan, plans, work } = v.page;
    const inPlan = plan ? [{ kind: 'plan', title: plan.title, address: plan.key }, ...plan.sprint.rows.filter((r) => r.group !== 'shipped').map((r): PageThing => ({ kind: 'item', title: r.title, address: r.key }))] : [];
    // What asks the reader comes first, then the epics in view.
    const asks = work?.rows.filter((r) => r.state === 'you').slice(0, 5).map((r): PageThing => ({ kind: 'item', title: r.title, address: r.key })) ?? [];
    const tops = work?.epics.slice(0, 6).map((e): PageThing => ({ kind: 'epic', title: e.title, address: e.key })) ?? [];
    const lines = plan ? [] : plans.slice(0, 6).map((x): PageThing => ({ kind: 'plan', title: x.title, address: x.key }));
    return { things: [{ kind: TAB_WORD[tab].toLowerCase(), title: `${v.title}: ${TAB_WORD[tab]}` }, ...inPlan, ...asks, ...tops, ...lines].slice(0, 12), acts: ['go', 'panel', 'filter'], filters: tab === 'work' ? listViews(v.page) : {} };
  },
  goals: page('goals'),
  // The place by the cut and year it shows, then its first goals the reader may open.
  'goals-place': (v) => {
    const cut = v.cuts.find((c) => c.on);
    const open = v.list.source.rows.filter((r) => !r.closed).slice(0, 10);
    return { things: [{ kind: 'goals', title: v.words, address: `goals${cut ? `/${cut.id}` : ''}#${v.year}` }, ...open.map((r): PageThing => ({ kind: 'goal', title: r.title, address: r.key }))], acts: ['go', 'panel', 'filter'], filters: goalsFilters(v) };
  },
  'goal-pack': page('goals'),
  style: page('style'),
  time: page('time'),
  jobs: page('jobs'),
  'space-jobs': page('jobs'),
  'admin-jobs': page('jobs'),
  showcases: page('showcases'),
  showcase: page('showcase'),
  'settings-home': page('settings'),
  notify: page('settings'),
  prefs: page('settings'),
  tokens: page('settings'),
  'space-settings': page('settings'),
  'your-sprout': page('settings'),
  'sprout-card': (v, title) => ({ things: [{ kind: 'Sprout card', title, address: `instructions/@me/cards/${v.card.id}` }], acts: READS }),
  'sprout-talk': (_v, title) => ({ things: [{ kind: 'Sprout card', title, address: 'instructions/@me/cards/talk' }], acts: READS }),
  'sprout-voice': (_v, title) => ({ things: [{ kind: 'writing voice', title, address: 'voice/@me' }], acts: READS }),
  'sprout-words': page('settings'),
  'sprout-engine': page('settings'),
  'sprout-reads': page('settings'),
  'sprout-tools': page('settings'),
  'team-voice': (v, title) => ({ things: [{ kind: 'publishing voice', title, address: v.space ? `voice/${v.space.slug}` : 'voice' }], acts: READS }),
  hub: page('admin'),
  'admin-hub': page('admin'),
  'admin-badges': page('admin'),
  'admin-keys': page('admin'),
  'admin-workspaces': page('admin'),
  'admin-connectors': page('admin'),
  'admin-data': page('admin'),
  'admin-workspace': page('admin'),
  'admin-area': page('admin'),
  'admin-money-limits': page('admin'),
  'admin-money-items': page('admin'),
  'admin-money-jobs': page('admin'),
  'admin-money-job': page('admin'),
  'admin-changes': page('admin'),
  'admin-friction': page('admin'),
  'admin-friction-person': page('admin'),
  'admin-sprout': page('admin'),
  'sprout-console': page('admin'),
  'admin-health': page('admin'),
  'admin-organization': page('admin'),
  'admin-guide': page('admin'),
  'admin-records': page('admin'),
  records: page('records'),
  new: page('new'),
  standard: page('standard'),
  exception: page('exception'),
  'scope-front': page('scope'),
  standards: page('standards'),
  conflict: page('conflict'),
  why: (v) => ({ things: [{ kind: 'why something is believed', title: v.of.name, ...(v.of.address ? { address: `why/${v.of.address}` } : {}) }], acts: READS }),
  flow: page('flow'),
  'new-kind': page('flow'),
  import: page('import'),
  api: page('api'),
  agents: page('agents'),
  agent: page('agent'),
  delegation: page('delegation'),
  run: page('run'),
  kit: page('kit'),
  sprout: page('sprout', []),
  'sprout-records': page('sprout', []),
  files: page('files'),
  file: (v, title) => ({ things: [{ kind: 'office file', title, address: v.address }], acts: READS }),
  go: page('go', []),
};

/** The declaration of the page on screen. */
export function declare(view: View, title: string): PageDecl {
  return (DECLARATIONS[view.kind] as (v: View, t: string) => PageDecl)(view, title);
}
