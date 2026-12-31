/** The viewer's client for the hub: every call carries the session's CSRF token and the expected version. */
import type { BoardOp, BoardState } from '@vantage/model/resolved';
import type { RoadmapData } from '@vantage/layout/core';
import type { BundleHub, BundleView } from './bundle.ts';
import type { SteerAction } from './steer-actions.ts';
import type { LinkedAnswer } from './linked.ts';
import type { DraftDiagnostic } from './editor/marks.ts';
import type { SharedComments } from '../../hub/src/page-comments/threads.ts';
import type { KeyLink } from '@vantage/model/keys';

/** Someone who can read the document, so a comment can mention them. */
export interface HubPerson {
  readonly id: string;
  readonly label: string;
}

export type ReactionKind = 'up' | 'wrong' | 'question';

export interface KindTally {
  readonly count: number;
  readonly people: readonly HubPerson[];
  /** Whether the reader holds this one. */
  readonly mine: boolean;
}

/** The reactions on one box in one view; orphaned when the box is no longer in the view. */
export interface BoxReactions {
  readonly view: string;
  readonly box: string;
  readonly orphaned: boolean;
  readonly total: number;
  readonly kinds: Readonly<Record<ReactionKind, KindTally>>;
}

/** An item that adds, changes, or retires boxes or views of the document, as the reader may see it. */
export interface HubPlanItem {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly stateText: string;
  readonly class: 'not-started' | 'in-progress' | 'done' | 'parked';
  readonly horizon: string | null;
  readonly workspace: string;
  readonly effects: readonly { readonly rel: 'adds' | 'changes' | 'retires'; readonly id: string }[];
}

/** A decision record that governs boxes or views of the document, or that its YAML or pages cite. */
export interface HubDecision {
  readonly id: string;
  /** SHOP-2001 */
  readonly ref: string;
  readonly title: string;
  readonly status: 'proposed' | 'accepted' | 'deprecated' | 'superseded';
  /** The record's page on the hub. */
  readonly url: string;
  readonly boxes: readonly string[];
  readonly views: readonly string[];
}

/** A thing a page embeds, as the hub drew it for this reader. */
export type HubEmbed = { readonly address: string } & (
  | { readonly status: 'closed' | 'gone' | 'drawing' }
  | {
      readonly status: 'ok';
      readonly kind: 'view' | 'box' | 'section' | 'slide' | 'item' | 'record' | 'query' | 'line';
      readonly key?: string;
      readonly title: string;
      readonly url?: string;
      readonly facts?: readonly string[];
      readonly class?: string;
      readonly html?: string;
      readonly svg?: string;
      readonly theme?: 'light' | 'dark';
      readonly rows?: readonly { readonly key: string; readonly title: string; readonly url: string; readonly state: string; readonly class: string }[];
      readonly more?: number;
    }
);

/** A link as the document holds it, which a drawn arrow may stand for several of. */
export interface LinkName {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly via?: readonly string[];
}

/** What names a box or a link, and what goes with it, told before a person takes it out. */
export interface Cited {
  readonly name: string;
  readonly version: string;
  readonly links: readonly (LinkName & { readonly words: string })[];
  readonly groups: readonly { readonly title: string; readonly rows: readonly { readonly text: string; readonly sub?: string; readonly href?: string }[] }[];
  /** Sources in places the reader cannot open. */
  readonly hidden: number;
}

export interface OpenCounts {
  readonly total: number;
  readonly byView: Readonly<Record<string, number>>;
  readonly byNode: Readonly<Record<string, number>>;
}

export interface HubVersion {
  readonly id: string;
  readonly message: string;
  readonly author: string | null;
  readonly authorLabel: string | null;
  readonly parent: string | null;
  readonly scores: Readonly<Record<string, number>>;
  readonly createdAt: string;
}

export interface SaveResponse {
  readonly status: 'saved' | 'unchanged';
  readonly version: { readonly id: string; readonly message: string };
  readonly message?: string;
}

export interface DiffChange {
  readonly kind: string;
  readonly id: string;
  readonly text: string;
}

export interface GuestLink {
  readonly id: string;
  readonly viewId: string | null;
  readonly expiresAt: string;
  readonly passcode: boolean;
  readonly opens: number;
  readonly createdAt: string;
  /** Only on the answer to a create: the link itself, which the hub does not keep. */
  readonly url?: string;
}

export interface ShareInfo {
  readonly canShare: boolean;
  readonly guestLinksAllowed: boolean;
  /** False when the hub turned guest links off everywhere; the dialog then offers no guest link tab at all. */
  readonly guestLinksOnHub: boolean;
  readonly guestLinks: readonly GuestLink[];
  readonly embedBase: string;
  readonly workspace: { readonly slug: string; readonly name: string; readonly kind: string; readonly url: string };
}

export type ExportFormat = 'png' | 'svg' | 'pdf' | 'pptx' | 'html' | 'drawio' | 'vsdx';

export interface ExportOptions {
  readonly format: ExportFormat;
  /** View ids; omit for every view. */
  readonly views?: readonly string[];
  /** One slide of the deck named, by its id; omit for every slide. */
  readonly slide?: string;
  readonly theme: 'light' | 'dark' | 'print' | 'colorblind';
  readonly titleBlock: boolean;
}

/** A file the hub made, and what it left out of it. */
export interface ExportedFile {
  readonly name: string;
  readonly blob: Blob;
  readonly warning?: string;
}

/** What the reader has spent against each limit that applies to them, in US dollars; a null limit is none. */
export interface Allowance {
  readonly blocked: boolean;
  readonly today: number;
  readonly daily: number | null;
  readonly month: number;
  readonly monthly: number | null;
  readonly orgMonth: number;
  readonly orgMonthly: number | null;
  /** The hub's time zone, in which a day starts at midnight and a month on the first. */
  readonly timeZone: string;
}

/** Unsaved YAML drawn for the editor: the view as the stage takes it, its score, and the checker's problems with their lines. */
export interface DraftPicture {
  readonly view: string | null;
  readonly views: readonly { readonly id: string; readonly title: string }[];
  readonly diagnostics: readonly DraftDiagnostic[];
  readonly metrics: { readonly score: number; readonly notes: readonly string[] } | null;
  readonly entry: BundleView | null;
}

/** A save from the editor: saved (with the merged text when the head had moved), unchanged, or a conflict to resolve. */
export type SourceSave =
  | { readonly status: 'saved' | 'unchanged'; readonly version: { readonly id: string }; readonly merged?: boolean; readonly yaml?: string }
  | { readonly status: 'conflict'; readonly head: { readonly id: string }; readonly preview: string; readonly conflicts: number };

/** An edit merged over the head without saving. */
export interface SourceMerge {
  readonly status: 'current' | 'merged' | 'conflict';
  readonly head: string;
  readonly yaml: string;
  readonly conflicts: number;
}

export class HubError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: Record<string, unknown> | undefined,
  ) {
    super(message);
    this.name = 'HubError';
  }
}

/** What a deck's style picker offers: each published style at its newest edition, and the default the deck's scope carries. */
export interface StyleChoices {
  readonly styles: readonly { readonly address: string; readonly title: string; readonly edition: number }[];
  readonly scopeDefault?: string;
}

/** A whiteboard after a save: the version, the one it was laid on, and the whole board as saved. */
export interface BoardSaved {
  readonly status: string;
  readonly version: { readonly id: string; readonly parent?: string | null };
  readonly board: BoardState;
}

/** A whiteboard after notes became work or a diagram; none of the two when nothing had to change. */
export interface BoardActed {
  readonly version?: string;
  readonly board?: BoardState;
}

export class HubClient {
  /** The head version the stage shows; writes name it so a stale panel gets a 409 instead of clobbering. */
  version: string;
  readonly canEdit: boolean;
  private readonly base: string;
  private readonly api: string;
  private readonly csrf: string | undefined;
  private readonly documentId: string;

  constructor(hub: BundleHub) {
    this.version = hub.version;
    this.canEdit = hub.canEdit;
    this.base = `${hub.apiBase}/documents/${encodeURIComponent(hub.documentId)}`;
    this.documentId = hub.documentId;
    this.api = hub.apiBase;
    this.csrf = hub.csrf;
  }

  /** Notes a thing the person did here, for their badges; one that does not reach the hub is let go. */
  did(deed: 'presented' | 'compared'): void {
    if (this.csrf === undefined) return;
    void fetch(`${this.api}/badges/did`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': this.csrf }, credentials: 'same-origin', body: JSON.stringify({ deed }) }).catch(() => undefined);
  }

  /** The published styles a deck may name, and its scope's default. */
  styles(): Promise<StyleChoices> {
    return this.call<StyleChoices>('/styles');
  }

  steer(action: SteerAction): Promise<SaveResponse> {
    return this.call<SaveResponse>('/steer', { action, expectedVersion: this.version });
  }

  cited(of: { readonly box: string } | { readonly view: string; readonly arrows: readonly string[]; readonly folded: readonly string[] }): Promise<Cited> {
    const q = new URLSearchParams('box' in of ? { box: of.box } : [['view', of.view], ...of.arrows.map((a) => ['arrow', a]), ...of.folded.map((f) => ['folded', f])]);
    return this.call<Cited>(`/cited?${q}`);
  }

  restore(version: string): Promise<SaveResponse> {
    return this.call<SaveResponse>('/restore', { version, expectedVersion: this.version });
  }

  comments(): Promise<SharedComments & { counts: OpenCounts }> {
    return this.call('/comments');
  }

  addComment(view: string, targets: readonly string[], text: string): Promise<unknown> {
    return this.call('/comments', { text, view, targets });
  }

  people(): Promise<{ people: HubPerson[] }> {
    return this.call('/people');
  }

  reactions(): Promise<{ reactions: BoxReactions[] }> {
    return this.call('/reactions');
  }

  addReaction(view: string, box: string, kind: ReactionKind, text?: string): Promise<unknown> {
    return this.call('/reactions', { view, box, kind, ...(text ? { text } : {}) });
  }

  removeReaction(view: string, box: string, kind: ReactionKind): Promise<unknown> {
    return this.call('/reactions', { view, box, kind }, 'DELETE');
  }

  /** The records that govern this document, and what each citation in `cite` names (citation to record id). */
  decisions(cite: readonly string[]): Promise<{ decisions: HubDecision[]; cited: Record<string, string> }> {
    return this.call(`/decisions${cite.length ? `?cite=${encodeURIComponent(cite.join(','))}` : ''}`);
  }

  /** What links to a page, and the glossary words it uses, as this reader may see them. */
  linked(view: string, opens: boolean): Promise<LinkedAnswer> {
    return this.call(`/linked?view=${encodeURIComponent(view)}${opens ? '&opens=1' : ''}`);
  }

  /** The items the reader may see that add, change, or retire this document's boxes and views. */
  plan(): Promise<{ items: HubPlanItem[]; lifecycle?: { view: string; kind: string; name: string; counts: Record<string, number> } }> {
    return this.call('/plan');
  }

  /** A roadmap's items as this reader may see them (VAN-3036). */
  async roadmap(prefix: string, toward: string | undefined): Promise<RoadmapData> {
    const res = await fetch(`${this.api}/kinds/${encodeURIComponent(prefix)}/roadmap${toward ? `?toward=${encodeURIComponent(toward)}` : ''}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (!res.ok) throw new HubError(res.status, `request failed (${res.status})`, undefined);
    return (await res.json()) as RoadmapData;
  }

  /** Items by key, as cards, for a page that names them; one the reader may not see answers an error in its place. */
  async items(keys: readonly string[]): Promise<{ items: ({ card: { key: string; title: string; state: string; stateText: string; class: string } } | { key: string; error: string })[] }> {
    const res = await fetch(`${this.api}/items?keys=${encodeURIComponent(keys.join(','))}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (!res.ok) throw new HubError(res.status, `request failed (${res.status})`, undefined);
    return (await res.json()) as { items: ({ card: { key: string; title: string; state: string; stateText: string; class: string } } | { key: string; error: string })[] };
  }

  /** Where each key opens for this reader (VAN-0005); a key it may not open is left out. */
  async links(keys: readonly string[]): Promise<{ links: Record<string, KeyLink> }> {
    // A term links the nearest definition from this document's workspace (VAN-3099).
    const res = await fetch(`${this.api}/links?keys=${encodeURIComponent(keys.join(','))}&document=${encodeURIComponent(this.documentId)}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (!res.ok) throw new HubError(res.status, `request failed (${res.status})`, undefined);
    return (await res.json()) as { links: Record<string, KeyLink> };
  }

  /** Lays acts on a whiteboard as it stands and saves one version (VAN-3056). `last` sends them as the page goes away. */
  board(view: string, ops: readonly BoardOp[], files?: Readonly<Record<string, string>>, last = false): Promise<BoardSaved> {
    return this.call<BoardSaved>('/board', { view, ops, ...(files && Object.keys(files).length ? { files } : {}) }, undefined, [], last);
  }

  /** Files notes of a whiteboard as items of a kind, each linked to its note. */
  boardItems(view: string, notes: readonly string[], kind: string): Promise<BoardActed & { items: readonly { note: string; key: string; title: string }[] }> {
    return this.call('/board/items', { view, notes, kind });
  }

  /** Makes a diagram of marks of a whiteboard, and puts it on the board. */
  boardDiagram(view: string, marks: readonly string[], title: string): Promise<BoardActed & { address: string; url: string; mark: string }> {
    return this.call('/board/diagram', { view, marks, ...(title ? { title } : {}) });
  }

  /** The kinds of work this reader may see, by the address a write files in each by. */
  async kinds(): Promise<readonly { address: string; name: string }[]> {
    const res = await fetch(`${this.api}/kinds`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (!res.ok) throw new HubError(res.status, `request failed (${res.status})`, undefined);
    return ((await res.json()) as { kinds: { address: string; name: string }[] }).kinds;
  }

  /** What the palette finds for some words: what a person may put on a board by name. */
  async found(q: string): Promise<Readonly<Record<'items' | 'records' | 'docs', readonly { key?: string; title: string; href: string; where?: string }[]>>> {
    const res = await fetch(`${this.api}/palette?q=${encodeURIComponent(q)}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (!res.ok) throw new HubError(res.status, `request failed (${res.status})`, undefined);
    return (await res.json()) as Readonly<Record<'items' | 'records' | 'docs', readonly { key?: string; title: string; href: string; where?: string }[]>>;
  }

  /** The things a page embeds, each drawn for this reader (VAN-3047). */
  embeds(addresses: readonly string[]): Promise<{ embeds: HubEmbed[] }> {
    return this.call('/embeds', { addresses });
  }

  /** The page of an item on the hub. */
  itemUrl(workspace: string, key: string): string {
    return `${this.api.replace(/\/api\/v1$/, '')}/w/${encodeURIComponent(workspace)}/work/${encodeURIComponent(key)}`;
  }

  versions(): Promise<{ head: string; versions: HubVersion[] }> {
    return this.call('/versions');
  }

  diffSvgUrl(a: string, b: string, view: string, theme: string): string {
    return `${this.base}/diff/${encodeURIComponent(a)}/${encodeURIComponent(b)}/${encodeURIComponent(view)}.svg?theme=${theme}`;
  }

  diffChanges(a: string, b: string, view: string): Promise<{ changes: DiffChange[] }> {
    return this.call(`/diff/${encodeURIComponent(a)}/${encodeURIComponent(b)}/${encodeURIComponent(view)}.json`);
  }

  source(): Promise<{ version: string; yaml: string }> {
    return this.call('/source');
  }

  draft(yaml: string, view: string | undefined, theme: 'light' | 'dark'): Promise<DraftPicture> {
    return this.call<DraftPicture>('/preview', { yaml, theme, ...(view ? { view } : {}) });
  }

  saveSource(yaml: string, message: string, expectedVersion: string): Promise<SourceSave> {
    return this.call<SourceSave>('/source', { yaml, message, expectedVersion }, undefined, [409]);
  }

  mergeSource(yaml: string, base: string): Promise<SourceMerge> {
    return this.call<SourceMerge>('/merge', { yaml, base });
  }

  share(): Promise<ShareInfo> {
    return this.call('/share');
  }

  createGuestLink(input: { expiresInHours: number; passcode?: string; view?: string }): Promise<GuestLink> {
    return this.call<GuestLink>('/guest-links', input);
  }

  revokeGuestLink(id: string): Promise<unknown> {
    return this.call(`/guest-links/${encodeURIComponent(id)}`, undefined, 'DELETE');
  }

  /** Deletes the document for good. */
  deleteDocument(): Promise<unknown> {
    return this.call('', undefined, 'DELETE');
  }

  /** The file, made by the hub the way a publication's is; a HubError with the hub's own words when it cannot, so an error is never saved as a file. */
  async exportFile(o: ExportOptions, signal: AbortSignal): Promise<ExportedFile> {
    const q = new URLSearchParams({ format: o.format, theme: o.theme, titleBlock: String(o.titleBlock) });
    if (o.views?.length) q.set('views', o.views.join(','));
    if (o.slide !== undefined) q.set('slide', o.slide);
    const res = await fetch(`${this.base}/export?${q.toString()}`, { credentials: 'same-origin', signal });
    if (!res.ok) throw await refused(res);
    const warning = res.headers.get('x-vantage-warnings');
    return { name: /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `export.${o.format}`, blob: await res.blob(), ...(warning ? { warning: decodeURIComponent(warning) } : {}) };
  }

  /** GET without a body, POST with one (or the method given); JSON both ways, errors as HubError with the server's message unless `answers` lists the status. */
  private async call<T>(path: string, body?: Record<string, unknown>, method?: 'DELETE', answers: readonly number[] = [], keepalive = false): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.csrf !== undefined) headers['x-csrf-token'] = this.csrf;
    const res = await fetch(`${this.base}${path}`, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers, credentials: 'same-origin', ...(keepalive ? { keepalive } : {}), ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok && !answers.includes(res.status)) throw new HubError(res.status, typeof json['error'] === 'string' ? json['error'] : `request failed (${res.status})`, json['details'] as Record<string, unknown> | undefined);
    return json as T;
  }
}

/** The hub's own words for why it refused. */
async function refused(res: Response): Promise<HubError> {
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return new HubError(res.status, typeof json['error'] === 'string' ? json['error'] : `request failed (${res.status})`, undefined);
}

/** A short relative time for history and comments: "just now", "5m ago", "3d ago", or the date. */
export function ago(iso: string, now = Date.now()): string {
  const ms = now - new Date(iso).getTime();
  const m = Math.round(ms / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d}d ago`;
  return iso.slice(0, 10);
}
