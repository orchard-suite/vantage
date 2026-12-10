/**
 * The Connectors and drift room (VAN-5048 point 4), as a model the app
 * draws: every connector as one square, colored by its last read and
 * grouped by kind; the one it opens, with its recent reads, how long it
 * has failed and what that stopped, and Read now and Stop beside it; the
 * documents whose boxes disagree with what was read, and the hub's links
 * to the catalog; and the publications with their last send.
 */
import type { AdminConnector, AdminPublication, FlowLine, FlowPolicy } from './admin-flows.ts';
import { connectorLine, publicationLine } from './admin-flows.ts';
import type { SourceRunRow } from '../sources/repo.ts';
import type { CatalogLinks, DriftDoc } from './connectors-data.ts';
import { CONNECTORS_TABS, connectorsHref, type ConnectorsTab } from './connectors-paths.ts';
import { plural, when } from './library.ts';
import { dayOf } from '../day.ts';

export type SquareTone = 'ok' | 'bad' | 'idle' | 'off' | 'wait';

export interface Square {
  readonly id: string;
  readonly name: string;
  readonly tone: SquareTone;
  /** What the square says on hover and to a screen reader. */
  readonly title: string;
  readonly href: string;
  readonly current: boolean;
}

export interface ReadLine {
  readonly id: string;
  /** When it finished, as an instant. */
  readonly at: string;
  readonly ok: boolean;
  readonly line: string;
  readonly error?: string;
  readonly warnings: readonly string[];
}

export interface OpenConnector {
  readonly flow: FlowLine;
  /** The reads have failed since this day, and what that stopped; absent while it reads. */
  readonly failing?: string;
  readonly reads: readonly ReadLine[];
  /** The newest failed read, which Open what failed shows. */
  readonly failedRead?: string;
  /** Where Read now sends; absent when it cannot read now. */
  readonly readNow?: string;
  readonly stop?: string;
}

export interface ConnectorsModel {
  readonly tab: ConnectorsTab;
  readonly tabs: readonly { readonly id: ConnectorsTab; readonly label: string; readonly href: string; readonly current: boolean }[];
  readonly sum: string;
  readonly connectors?: {
    readonly groups: readonly { readonly kind: string; readonly label: string; readonly squares: readonly Square[] }[];
    readonly key: readonly { readonly tone: SquareTone; readonly label: string; readonly n: number }[];
    readonly open?: OpenConnector;
    /** Connectors that wait for an admin's approval, each with its line and its acts. */
    readonly waiting: readonly FlowLine[];
  };
  readonly drift?: {
    readonly docs: readonly { readonly name: string; readonly href: string; readonly workspace: string; readonly line: string; readonly at: string }[];
    readonly catalog: readonly { readonly name: string; readonly text: string; readonly tone: 'ok' | 'warn' | '' }[];
  };
  readonly publications?: { readonly lines: readonly FlowLine[]; readonly note: string; readonly waiting?: string };
}

const KEY: readonly [SquareTone, string][] = [
  ['ok', 'Read'],
  ['bad', 'Failed'],
  ['wait', 'Waits for approval'],
  ['idle', 'Never read'],
  ['off', 'Stopped or paused'],
];

function toneOf(c: AdminConnector, policy: FlowPolicy): SquareTone {
  const s = c.row;
  if (c.workspaceOff || s.approval === 'stopped' || !s.enabled) return 'off';
  if (s.approval === 'pending' && policy.CONNECTOR_APPROVAL) return 'wait';
  if (!s.last_run) return 'idle';
  return s.last_run.status === 'failed' ? 'bad' : 'ok';
}

/** A connector kind as people read it: `jira-mirror` reads Jira mirror. */
const kindWords = (k: string): string => {
  const w = k.replace(/[-_]+/g, ' ');
  return w.charAt(0).toUpperCase() + w.slice(1);
};

function readLine(r: SourceRunRow): ReadLine {
  const c = r.counts;
  return {
    id: r.id,
    at: new Date(r.finished_at).toISOString(),
    ok: r.status === 'ok',
    line: r.status === 'ok' ? `Read ${plural(c.entities ?? 0, 'thing')} and ${plural(c.relations ?? 0, 'link')}` : 'The read failed',
    ...(r.error ? { error: r.error } : {}),
    warnings: r.warnings,
  };
}

function openOne(c: AdminConnector, reads: readonly SourceRunRow[], since: Date | undefined, policy: FlowPolicy, now: number): OpenConnector {
  const s = c.row;
  const failed = reads.find((r) => r.status === 'failed');
  const off = c.workspaceOff || s.approval === 'stopped';
  const stop = `/api/v1/admin/connectors/${encodeURIComponent(s.id)}/stop`;
  const flow = connectorLine(c, policy, now);
  return {
    // Stop sits beside Read now, so the card keeps only its other acts.
    flow: { ...flow, acts: flow.acts === 'off' ? 'off' : flow.acts.filter((a) => a.url !== stop) },
    ...(since ? { failing: `Its reads have failed since ${dayOf(since)}, ${when(since, now).toLowerCase()}, so nothing new from it has reached ${c.workspaceName} since then.` } : {}),
    reads: reads.slice(0, 10).map(readLine),
    ...(failed ? { failedRead: failed.id } : {}),
    ...(!off && s.enabled && s.every_minutes !== null ? { readNow: `/api/v1/workspaces/${encodeURIComponent(c.workspaceSlug)}/connectors/${encodeURIComponent(s.id)}/run` } : {}),
    ...(!off ? { stop } : {}),
  };
}

const driftLine = (c: DriftDoc['counts']): string =>
  [c.declaredNotObserved ? `${plural(c.declaredNotObserved, 'box', 'boxes')} nothing real backs` : '', c.observedNotDeclared ? `${plural(c.observedNotDeclared, 'thing')} no box shows` : '', c.factMismatch ? `${plural(c.factMismatch, 'fact')} that ${c.factMismatch === 1 ? 'differs' : 'differ'}` : ''].filter(Boolean).join(', ');

function catalogLines(k: CatalogLinks, now: number): NonNullable<ConnectorsModel['drift']>['catalog'] {
  return [
    { name: 'Inventory to the catalog', text: !k.push.set ? 'Off: the hub pushes nothing' : k.push.at ? `Sent ${when(k.push.at, now).toLowerCase()}, ${plural(k.push.entities ?? 0, 'thing')}` : 'On, and nothing sent yet', tone: !k.push.set ? '' : k.push.at ? 'ok' : 'warn' },
    { name: 'Approvals from other systems', text: k.ask ? 'On: the Inbox shows what waits there' : 'Off: the Inbox shows only the hub’s own', tone: k.ask ? 'ok' : '' },
    { name: 'Diagrams bound to what is real', text: k.bound ? `${plural(k.bound, 'diagram')} ${k.bound === 1 ? 'has' : 'have'} a box a connector backs` : 'No diagram binds a box yet', tone: k.bound ? 'ok' : '' },
  ];
}

export interface ConnectorsInput {
  readonly tab: ConnectorsTab;
  readonly open?: string | undefined;
  readonly connectors: readonly AdminConnector[];
  readonly publications: readonly AdminPublication[];
  readonly policy: FlowPolicy;
  /** When each failing connector's failing began. */
  readonly since: ReadonlyMap<string, Date>;
  /** The open connector's recent reads, newest first. */
  readonly reads?: readonly SourceRunRow[];
  readonly drift?: { readonly drift: readonly DriftDoc[]; readonly catalog: CatalogLinks };
}

/** The connector the room opens: the one asked for, else the one that has failed longest. */
export function openedConnector(connectors: readonly AdminConnector[], since: ReadonlyMap<string, Date>, open?: string): AdminConnector | undefined {
  const asked = open ? connectors.find((c) => c.row.id === open) : undefined;
  if (asked) return asked;
  const began = (c: AdminConnector): number => since.get(c.row.id)?.getTime() ?? new Date(c.row.last_run!.at).getTime();
  const failing = connectors.filter((c) => !c.workspaceOff && c.row.approval !== 'stopped' && c.row.last_run?.status === 'failed');
  return failing.sort((a, b) => began(a) - began(b))[0];
}

/** The publications that wait for an admin, said once above the list. */
function publicationsWaiting(i: ConnectorsInput): { readonly waiting?: string } {
  const n = i.policy.PUBLICATION_APPROVAL ? i.publications.filter((p) => !p.workspaceOff && p.row.approval === 'pending').length : 0;
  return n ? { waiting: `${plural(n, 'publication')} ${n === 1 ? 'waits' : 'wait'} for approval` } : {};
}

export function connectorsModel(i: ConnectorsInput, now = Date.now()): ConnectorsModel {
  const tones = i.connectors.map((c) => toneOf(c, i.policy));
  const failed = tones.filter((t) => t === 'bad').length;
  const opened = i.tab === 'connectors' ? openedConnector(i.connectors, i.since, i.open) : undefined;
  const kinds = [...new Set(i.connectors.map((c) => c.row.connector))].sort((a, b) => i.connectors.filter((c) => c.row.connector === b).length - i.connectors.filter((c) => c.row.connector === a).length || a.localeCompare(b));
  const words: Readonly<Record<ConnectorsTab, string>> = { connectors: `Connectors ${i.connectors.length}`, drift: `Drift ${i.drift?.drift.length ?? ''}`.trim(), publications: `Publications ${i.publications.length}` };
  return {
    tab: i.tab,
    tabs: CONNECTORS_TABS.map((t) => ({ id: t, label: words[t], href: connectorsHref({ tab: t }), current: t === i.tab })),
    sum: `${plural(i.connectors.length, 'connector')} read in, ${tones.filter((t) => t === 'ok').length} read fine last time${failed ? `, ${failed} failed` : ''}. ${plural(i.publications.length, 'publication')} ${i.publications.length === 1 ? 'sends' : 'send'} out.`,
    ...(i.tab === 'connectors'
      ? {
          connectors: {
            groups: kinds.map((k) => {
              const all = i.connectors.map((c, n) => ({ c, tone: tones[n]! })).filter((x) => x.c.row.connector === k);
              return {
                kind: k,
                label: kindWords(k),
                squares: all.map(({ c, tone }) => ({ id: c.row.id, name: c.row.name, tone, title: `${c.row.name}, into ${c.workspaceName}: ${KEY.find(([t]) => t === tone)![1].toLowerCase()}${c.row.last_run ? ` ${when(new Date(c.row.last_run.at), now).toLowerCase()}` : ''}`, href: connectorsHref({ open: c.row.id }), current: c.row.id === opened?.row.id })),
              };
            }),
            key: KEY.map(([tone, label]) => ({ tone, label, n: tones.filter((t) => t === tone).length })).filter((k) => k.n),
            ...(opened ? { open: openOne(opened, i.reads ?? [], opened.row.last_run?.status === 'failed' ? (i.since.get(opened.row.id) ?? new Date(opened.row.last_run.at)) : undefined, i.policy, now) } : {}),
            waiting: i.connectors.filter((c, n) => tones[n] === 'wait').map((c) => connectorLine(c, i.policy, now)),
          },
        }
      : {}),
    ...(i.tab === 'drift' && i.drift
      ? { drift: { docs: i.drift.drift.map((d) => ({ name: d.name, href: `/w/${d.workspace}/${d.slug}`, workspace: d.workspace, line: driftLine(d.counts), at: d.updatedAt.toISOString() })), catalog: catalogLines(i.drift.catalog, now) } }
      : {}),
    ...(i.tab === 'publications'
      ? { publications: { ...publicationsWaiting(i), lines: i.publications.map((p) => publicationLine(p, i.policy, now)), note: `Publications send a diagram's pictures to a place outside the hub. ${i.policy.PUBLICATION_APPROVAL ? 'A new or changed one sends only once you approve it.' : 'They send without approval here; you can stop any of them.'}` } }
      : {}),
  };
}
