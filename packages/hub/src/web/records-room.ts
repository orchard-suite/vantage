/**
 * The Records and standards room at /admin/records (VAN-5048 point 7), by
 * tab: who rules each registry and the proposals waiting, oldest first;
 * the open insights across the organization, each assigned or dismissed
 * from its row; each scope's standard editions and exceptions; and every
 * kind of work beside the kind it builds on, with where copies differ. A
 * steward opens it narrowed to the scopes they lead.
 */
import type { ViewTab } from './view-tabs.ts';
import type { RecordsFacts } from './records-room-data.ts';
import type { KindRow, KindDef } from '../tracking/kinds.ts';
import type { ExceptionState } from '../standards/exceptions.ts';
import { adminGovernanceModel, type AdminGovernanceModel } from './admin-governance.ts';
import { kindLines, type KindLine } from './admin-work.ts';
import { inForce } from '../standards/exceptions.ts';
import { PAIR, scopeName } from '../standards/model.ts';
import { isShipped, rootOf, shippedDef } from '../tracking/kinds.ts';
import { itemHref } from '../desk/panel.ts';
import { dayOf } from '../day.ts';
import { plural } from './library.ts';
import { RECORDS_TABS, recordsHref, type RecordsTab } from './records-paths.ts';

const TAB_WORDS: Readonly<Record<RecordsTab, string>> = { rulers: 'Rulers and proposals', findings: 'Findings', standards: 'Standards', kinds: 'Kinds of work' };

/** One open insight: what it says, where, how old, and who owns it. */
export interface FindingRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly severity: string;
  readonly detector: string;
  readonly space: string;
  readonly raised: string;
  readonly days: number;
  readonly owner: string | null;
  /** The reader owns it, so may dismiss it; anyone else assigns it first. */
  readonly mine: boolean;
  readonly move: string;
}

export interface EditionLine {
  readonly scope: string;
  readonly href: string;
  readonly published: string;
  readonly next: string | null;
  readonly problems: readonly string[];
  readonly exceptions: string;
}

export interface ExceptionLine {
  readonly number: number;
  readonly scope: string;
  readonly line: string;
  readonly reason: string;
  readonly state: string;
  readonly tone: 'warn' | 'info' | '';
  readonly ends: string;
  readonly by: string;
}

/** A kind of work, where it lives, and how it differs from what it builds on. */
export interface KindCopy extends KindLine {
  readonly space: string;
  readonly differs: string;
  readonly same: boolean;
}

/** Kinds that build on one base, side by side. */
export interface KindGroup {
  readonly base: string;
  readonly kinds: readonly KindCopy[];
  readonly line: string;
}

export interface RecordsRoomModel {
  readonly tab: RecordsTab;
  readonly tabs: readonly ViewTab[];
  /** Says the room is narrowed, and to what, for a steward. */
  readonly narrowed: string | null;
  readonly admin: boolean;
  readonly rulers?: AdminGovernanceModel;
  readonly findings?: { readonly sum: string; readonly rows: readonly FindingRow[]; readonly more: number; readonly assign: string };
  readonly standards?: { readonly editions: readonly EditionLine[]; readonly exceptions: readonly ExceptionLine[] };
  readonly kinds?: { readonly sum: string; readonly groups: readonly KindGroup[] };
}

const DAY = 86_400_000;
const scopeLabel = (key: string, names: ReadonlyMap<string, string>): string =>
  key
    .split(PAIR)
    .map((k) => (k === '' ? 'The estate' : (names.get(scopeName(k)) ?? scopeName(k))))
    .join(' for ');

function findings(f: RecordsFacts, now: number): NonNullable<RecordsRoomModel['findings']> {
  const rows = f.insights.map((i) => ({
    key: i.key,
    title: i.title,
    href: itemHref(i.slug, i.key),
    severity: i.severity ?? 'unrated',
    detector: i.detector ?? 'filed by hand',
    space: i.space,
    raised: dayOf(i.raised),
    days: Math.floor((now - i.raised.getTime()) / DAY),
    owner: i.owner,
    mine: i.mine,
    move: `/api/v1/items/${encodeURIComponent(i.key)}/move`,
  }));
  const total = rows.length + f.moreInsights;
  const nobody = rows.filter((r) => !r.owner).length;
  const high = rows.filter((r) => r.severity === 'high').length;
  const sum = total ? `${plural(total, 'open finding')}${high ? `, ${high} high` : ''}${nobody ? `; ${nobody} with nobody to own ${nobody === 1 ? 'it' : 'them'}` : ''}.` : 'No open findings.';
  return { sum, rows, more: f.moreInsights, assign: '/api/v1/items' };
}

const STATE_WORDS: Readonly<Record<ExceptionState, string>> = { requested: 'Asked', incomplete: 'Incomplete', granted: 'In force', revoked: 'Revoked', ended: 'Ended' };
const STATE_ORDER: readonly ExceptionState[] = ['requested', 'incomplete', 'granted', 'ended', 'revoked'];

/** An actor as a person reads it: their address or name, and a token when one acted for them. */
function publisher(actor: string, people: ReadonlyMap<string, string>): string {
  const id = actor.split(' ')[0]!;
  return `${people.get(id) ?? id}${/ via token /.test(actor) ? ' through a token' : ''}`;
}

function standards(f: RecordsFacts, today: string): NonNullable<RecordsRoomModel['standards']> {
  const keys = [...new Set([...f.published.keys(), ...f.next.keys()])].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : scopeLabel(a, f.scopeNames).localeCompare(scopeLabel(b, f.scopeNames))));
  const editions = keys.map((key) => {
    const pub = f.published.get(key);
    const next = f.next.get(key);
    const mine = f.exceptions.filter((e) => e.scope === key);
    const live = mine.filter((e) => inForce(e, today)).length;
    const asked = mine.filter((e) => e.state === 'requested' || e.state === 'incomplete').length;
    return {
      scope: scopeLabel(key, f.scopeNames),
      href: `/standards/${encodeURIComponent(scopeName(key.split(PAIR)[0]!))}`,
      published: pub ? `Edition ${pub.version}${pub.publishedAt ? `, published ${dayOf(pub.publishedAt)}` : ''}${pub.publishedBy ? ` by ${publisher(pub.publishedBy, f.people)}` : ''}` : 'None published yet',
      next: next ? `Edition ${next.version} ${next.state === 'refused' ? 'was refused' : 'waits to publish'}` : null,
      problems: next?.problems ?? [],
      exceptions: [live ? `${live} in force` : '', asked ? `${asked} asked` : ''].filter(Boolean).join(', ') || 'None',
    };
  });
  const order = (s: ExceptionState): number => STATE_ORDER.indexOf(s);
  const exceptions = [...f.exceptions]
    .sort((a, b) => order(a.state) - order(b.state) || b.number - a.number)
    .map((e) => {
      const live = inForce(e, today);
      const state = e.state === 'granted' && !live ? 'Ended' : STATE_WORDS[e.state];
      return {
        number: e.number,
        scope: scopeLabel(e.scope, f.scopeNames),
        line: f.lineRefs.get(e.line) ?? e.line,
        reason: e.reason,
        state,
        tone: e.state === 'requested' || e.state === 'incomplete' ? ('warn' as const) : live ? ('info' as const) : ('' as const),
        ends: e.ends ?? '',
        by: e.state === 'granted' ? `Granted by ${e.granted_by ?? 'nobody named'}` : `Asked by ${e.asked_by ?? 'nobody named'}`,
      };
    });
  return { editions, exceptions };
}

/** The definition a kind builds on: another kind by id, else the shipped kind it names. */
function baseOf(def: KindDef, byId: ReadonlyMap<string, KindRow>): { name: string; def: KindDef } | undefined {
  const parent = def.baseId ? byId.get(def.baseId) : undefined;
  if (parent) return { name: parent.address, def: parent.definition };
  if (def.base && isShipped(def.base)) return { name: `the shipped ${def.base}`, def: shippedDef(def.base) };
  return undefined;
}

/** The states a kind adds and drops against its base, in words. */
function differs(def: KindDef, base: { name: string; def: KindDef } | undefined): { line: string; same: boolean } {
  if (!base) return { line: 'Builds on nothing; its own flow', same: true };
  const has = new Set(def.states.map((s) => s.id));
  const had = new Set(base.def.states.map((s) => s.id));
  const added = def.states.filter((s) => !had.has(s.id)).map((s) => s.text);
  const dropped = base.def.states.filter((s) => !has.has(s.id)).map((s) => s.text);
  const gates = (d: KindDef): number => d.moves.filter((m) => m.approval).length;
  const gate = gates(def) - gates(base.def);
  const parts = [added.length ? `adds ${added.join(', ')}` : '', dropped.length ? `drops ${dropped.join(', ')}` : '', gate ? `${gate > 0 ? `${plural(gate, 'more approval step')}` : `${plural(-gate, 'fewer approval step')}`}` : ''].filter(Boolean);
  if (!parts.length) return { line: `The same stages as ${base.name}`, same: true };
  const text = parts.join('; ');
  return { line: `Against ${base.name}: ${text}`, same: false };
}

function kinds(f: RecordsFacts): NonNullable<RecordsRoomModel['kinds']> {
  const byId = new Map(f.kinds.map((k) => [k.id, k]));
  const spaces = new Map(f.spaces.map((s) => [s.id, s]));
  const groups = new Map<string, KindCopy[]>();
  for (const k of f.kinds) {
    const s = spaces.get(k.workspace_id);
    if (!s) continue;
    const [line] = kindLines(s.slug, [k], s.selfApprove);
    const d = differs(k.definition, baseOf(k.definition, byId));
    const root = rootOf(k.definition) ?? 'its own';
    groups.set(root, [...(groups.get(root) ?? []), { ...line!, space: s.name, differs: d.line, same: d.same }]);
  }
  const out = [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([base, list]) => {
      const off = list.filter((k) => !k.same).length;
      return { base, kinds: list, line: `${plural(list.length, 'kind')}${off ? `, ${off} differing from what ${off === 1 ? 'it builds' : 'they build'} on` : ', each as its base'}` };
    });
  return { sum: `${plural(f.kinds.length, 'kind')} of work across ${plural(f.spaces.length, 'workspace')}.`, groups: out };
}

export function recordsRoomModel(f: RecordsFacts, tab: RecordsTab, now = Date.now()): RecordsRoomModel {
  return {
    tab,
    tabs: RECORDS_TABS.map((id) => ({ label: TAB_WORDS[id], href: recordsHref(id), current: id === tab })),
    narrowed: f.narrowed.length ? `Narrowed to what you lead: ${f.narrowed.join(', ')}.` : null,
    admin: f.admin,
    ...(tab === 'rulers' ? { rulers: adminGovernanceModel(f.governance, f.deputies) } : {}),
    ...(tab === 'findings' ? { findings: findings(f, now) } : {}),
    ...(tab === 'standards' ? { standards: standards(f, dayOf(new Date(now))) } : {}),
    ...(tab === 'kinds' ? { kinds: kinds(f) } : {}),
  };
}
