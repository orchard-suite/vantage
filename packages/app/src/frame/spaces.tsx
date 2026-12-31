/**
 * The Spaces panel beside the rail (VAN-5017): the reader's own space;
 * Starred (their favorite spaces and the organization's pins, VAN-5012,
 * dragged to order them) with the starred documents under them; then every
 * space they may open, flat under one heading per scope (shell-groups.ts);
 * then what they hid; then, for an org reader or a Platform admin, every
 * space their reach opens beyond their own, under Across the org (VAN-3203).
 * The open space shows its lines. At its foot, a new
 * team workspace and how to connect an agent.
 */
import { WriteError } from '../kit/controls.tsx';
import { useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { FrameNode } from '../../../hub/src/web/app-page.ts';
import type { FrameWorkspace } from '../../../hub/src/web/frame-model.ts';
import type { ShellSpace } from '../../../hub/src/web/shell-data.ts';
import { panelGroups, type PanelGroup } from '../../../hub/src/web/shell-groups.ts';
import { favoriteList, type Favorite } from '../../../hub/src/favorites/list.ts';
import { AREA_NAME } from '../../../hub/src/areas/words.ts';
import { kindWord } from '../../../hub/src/tracking/kind-words.ts';
import { OFF_THE_LIST } from '../../../hub/src/web/off-the-list.ts';
import type { DocumentForm } from '../../../hub/src/documents/form.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { PersonFace, Seal, SpaceTile } from '../kit/marks.tsx';
import { send } from '../lib/api.ts';
import { refreshFrame, type FrameModel } from '../lib/frame.ts';
import { navigate } from '../lib/router.ts';
import { useKeepHere } from '../lib/thing-drag.ts';
import { AgentBox } from './agent-box.tsx';
import { useFollowHere } from './follow-here.ts';
import { StarredSpaces } from './starred.tsx';
import { RailTip, RailTips } from './rail-tip.tsx';
import { buildersHref } from '../../../hub/src/floor/words.ts';

/** The icon each form of document wears, in the panel, the Library, and the document page. */
export const FORM_ICON: Record<DocumentForm, IconName> = { diagram: 'diagram', board: 'sticky', pages: 'page', guide: 'book', deck: 'deck', roadmap: 'road', style: 'gear', kind: 'gear' };

type FavMark = Pick<Favorite, 'pinned' | 'removable'>;
const STAR_LABEL = { add: 'Star {}', remove: 'Unstar {}', hide: 'Hide {} from your Starred', unhide: 'Show {} in your Starred again' } as const;

/** What the panel draws from: the frame, the open space and its lit line, and what the reader starred and hid. */
export interface PanelCtx {
  readonly frame: FrameModel;
  readonly open?: string;
  readonly node?: FrameNode | undefined;
  readonly favs: ReadonlyMap<string, FavMark>;
  readonly hidden: ReadonlySet<string>;
  /** Saves the reader's Starred: their own in order, and what they hid. */
  readonly saveFavorites: (mine: readonly string[], hidden?: readonly string[]) => Promise<void>;
  readonly onCreate: (o: { readonly space?: string }) => void;
  /** The areas inside each space, by the space's slug (VAN-2033). */
  readonly areas: Readonly<Record<string, readonly FrameWorkspace[]>>;
  /** The rows are spaces beyond the reader's own (VAN-3203): they are not the reader's to star or hide. */
  readonly beyond?: true;
}

const cur = (on: boolean) => (on ? { 'aria-current': 'page' as const } : {});

/** A kind's name inside its own space: the space's name taken off its front, the rest capitalized. */
export function shortKind(kind: string, space: string): string {
  const rest = kind.toLowerCase().startsWith(`${space.toLowerCase()} `) ? kind.slice(space.length + 1).trim() : kind;
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : kind;
}

function Line({ lead, label, href, on, ct, hint, children }: { readonly lead?: ReactNode; readonly label: ReactNode; readonly href: string; readonly on: boolean; readonly ct?: number | string | undefined; readonly hint?: string; readonly children?: ReactNode }) {
  return (
    <>
      <a className="nv" href={href} title={hint} {...cur(on)}>
        {lead}
        <span className="t">{label}</span>
        {ct !== undefined ? <span className="ct">{String(ct)}</span> : null}
      </a>
      {children}
    </>
  );
}

/** A fold of lines (More): open while the page is one of them, and the reader's to toggle. */
function Fold({ lead, label, ct, on, children }: { readonly lead?: ReactNode; readonly label: string; readonly ct?: number; readonly on: boolean; readonly children: ReactNode }) {
  return (
    <details className="tn tn-more" open={on}>
      <summary className="nv">
        <Icon name="right" size={12} className="tw" />
        {lead}
        <span className="t">{label}</span>
        {ct !== undefined ? <span className="ct">{ct}</span> : null}
      </summary>
      <div className="tree">{children}</div>
    </details>
  );
}

/** A space's Journal line: it opens on today, and says so when today has a page. */
function JournalLine({ href, on, today }: { readonly href: string; readonly on: boolean; readonly today: boolean }) {
  return <Line lead={<Icon name="clock" size={14} />} label="Journal" href={href} on={on} ct={today ? 'today •' : undefined} {...(today ? { hint: "Today's page is written" } : {})} />;
}

/** The open space's lines. */
function SpaceLines({ c, w, s, inner }: { readonly c: PanelCtx; readonly w: FrameWorkspace; readonly s: ShellSpace | undefined; readonly inner?: ReactNode }) {
  const base = `/w/${encodeURIComponent(w.slug)}`;
  const tab = (t: string, more = ''): string => `${base}?tab=${t}${more}`;
  const n = c.node;
  // Inside the space, a kind reads by its job when the space keeps one kind for it (VAN-3103), else by its name without the space's own (VAN-5034).
  const kindLabel = (k: ShellSpace['kinds'][number]): string => kindWord(shortKind(k.name, w.name), k.job);
  const board = (k: ShellSpace['kinds'][number]): string => tab('work', `&kind=${encodeURIComponent(k.address.slice(k.address.indexOf('/') + 1))}`);
  // A kind is a word on a row and a facet of the one Work list, never a line of its own (VAN-5073). Goals are not work (VAN-3085) and draw on one Goals line; a roadmap's outcomes draw on the Orchestrate page (VAN-3126).
  // Follow-ups are waits the person's agents keep (VAN-3116): one Agent watchlist line, apart from the person's own work. Orders, proposals, and insights are not work either (VAN-3201).
  const kinds = (s?.kinds ?? []).filter((k) => !k.goal && !k.roadmap && !(k.job && OFF_THE_LIST.includes(k.job)));
  const watch = s?.kinds.find((k) => k.job === 'follow-up');
  const roadmaps = (s?.kinds ?? []).filter((k) => k.roadmap);
  const goals = (s?.kinds ?? []).filter((k) => k.goal);
  const regs = s?.registries ?? [];
  const records = (prefix?: string): string => `${base}/records${prefix ? `?registry=${encodeURIComponent(prefix)}` : ''}`;
  const parts: [string, string][] = [...(kinds.length ? ([['runs', 'Runs'], ['analytics', 'Analytics'], ['showcases', 'Showcases']] as [string, string][]) : []), ['settings', 'Settings']];
  const partHref = (t: string): string => (t === 'runs' ? buildersHref(w.slug) : t === 'settings' ? `/settings/spaces/${encodeURIComponent(w.slug)}` : t === 'showcases' ? `/w/${encodeURIComponent(w.slug)}/showcases` : tab(t));
  // A person's own space hides a registry that holds nothing yet, unless the page is on it.
  const shownRegs = s?.personal ? regs.filter((r) => r.count > 0 || n === `records:${r.prefix}`) : regs;
  const recordsLine =
    shownRegs.length === 1 ? (
      <Line lead={<Seal />} label="Records" hint={shownRegs[0]!.prefix} href={records(regs.length === 1 ? undefined : shownRegs[0]!.prefix)} on={n === 'records' || n === `records:${shownRegs[0]!.prefix}`} ct={shownRegs[0]!.count} />
    ) : shownRegs.length > 1 ? (
      <Line lead={<Seal />} label="Records" href={records()} on={n === 'records'}>
        <div className="tree">
          {shownRegs.map((r) => (
            <Line key={r.prefix} label={r.name} hint={r.prefix} href={records(r.prefix)} on={n === `records:${r.prefix}`} ct={r.count} />
          ))}
        </div>
      </Line>
    ) : null;
  const orchestrate = (
    // Every space has an Orchestrate page, read from the work that serves it wherever it lives (VAN-3068, VAN-3133).
    <Line lead={<Icon name="road" size={14} />} label="Orchestrate" href={`${base}/orchestrate`} on={n === 'map' || roadmaps.some((k) => n === `work:${k.address}`)} ct={s?.personal ? undefined : roadmaps.reduce((t, k) => t + k.count, 0) || undefined} />
  );
  const docs = <Line lead={<Icon name="book" size={14} />} label="Docs" href={`/library?space=${encodeURIComponent(w.slug)}`} on={n === 'docs'} ct={w.count || undefined} />;
  return (
    <div className="tree">
      {/* The journal is the one line every person's space holds, so it leads (VAN-5080). */}
      {s?.journal ? <JournalLine href={tab('journal')} on={n === 'part:journal'} today={s.today === true} /> : null}
      <Line lead={<Icon name="layers" size={14} />} label="Overview" href={base} on={n === 'room'} />
      {kinds.length ? <Line lead={<Icon name="list" size={14} />} label="Work" href={tab('work')} on={n === 'work' || kinds.some((k) => n === `work:${k.address}`)} ct={s?.personal ? undefined : kinds.reduce((t, k) => t + k.count, 0) || undefined} /> : null}
      {s?.personal ? null : orchestrate}
      {/* A personal space's Goals line is its owner's goals in every workspace (VAN-3108), so it shows with no goal kind of its own and counts none. */}
      {goals.length || s?.personal ? <Line lead={<Icon name="target" size={14} />} label="Goals" href={`${base}/goals`} on={n === 'goals' || goals.some((k) => n === `work:${k.address}`)} ct={s?.personal ? undefined : goals.reduce((t, k) => t + k.count, 0)} /> : null}
      {/* Who runs it and who works in it (VAN-5102), once there are two of them. */}
      {s?.people ? <Line lead={<Icon name="users" size={14} />} label="People" href={`${base}/people`} on={n === 'people'} ct={s.people} /> : null}
      {/* A person's own space reads what they keep first: their docs, then their records, then the work in motion. */}
      {s?.personal ? docs : null}
      {recordsLine}
      {s?.personal ? orchestrate : null}
      {s?.standard !== undefined ? <Line lead={<Icon name="standard" size={14} />} label="Standard" href={`${base}/standard`} on={n === 'standard'} ct={`ed. ${s.standard}`} /> : null}
      {s?.personal ? null : docs}
      <Line lead={<Icon name="timeline" size={14} />} label="Activity" href={`${base}/activity`} on={n === 'activity'} />
      {inner}
      {/* The places people open less sit one fold down (VAN-5059): nothing leaves the space. */}
      <Fold label="More" on={n === 'jobs' || (watch !== undefined && n === `work:${watch.address}`) || parts.some(([t]) => n === `part:${t}`)}>
        <Line lead={<Icon name="play" size={14} />} label="Jobs" href={`${base}/jobs`} on={n === 'jobs'} ct={s?.jobs ? `${s.jobs.on} on` : undefined} />
        {watch ? <Line lead={<Icon name="eye" size={14} />} label={kindLabel(watch)} hint="What your agents keep an eye on for you; nothing here is yours to do" href={board(watch)} on={n === `work:${watch.address}`} ct={watch.count} /> : null}
        {parts.map(([t, label]) => (
          <Line key={t} label={label} href={partHref(t)} on={n === `part:${t}`} />
        ))}
      </Fold>
      {s?.author ? (
        <button type="button" className="nv add" onClick={() => c.onCreate({ space: w.slug })}>
          <Icon name="plus" size={14} />
          <span className="t">Add</span>
        </button>
      ) : null}
    </div>
  );
}

/** The act beside a space: a star, pressed when it is starred; a pin mark for one the organization pins, a button only when the reader may hide it. */
export function StarButton({ c, slug, name, hidden }: { readonly c: PanelCtx; readonly slug: string; readonly name: string; readonly hidden: boolean }) {
  const fav = c.favs.get(slug);
  const [busy, setBusy] = useState(false);
  if (fav?.pinned && !fav.removable)
    return (
      <span className="sp-act sp-pin" title="Pinned for everyone">
        <Icon name="pin" size={14} />
      </span>
    );
  const what = fav?.pinned ? 'hide' : hidden ? 'unhide' : fav ? 'remove' : 'add';
  const label = STAR_LABEL[what].replace('{}', name);
  const act = (): void => {
    const state = c.frame.user.favorites;
    if (!state) return;
    let mine = favoriteList(state, new Set(c.frame.workspaces.map((w) => w.slug))).filter((f) => !f.pinned).map((f) => f.slug);
    let hide = [...c.hidden];
    if (what === 'add') mine = [...mine, slug];
    else if (what === 'remove') mine = mine.filter((x) => x !== slug);
    else if (what === 'hide') hide = [...hide, slug];
    else hide = hide.filter((x) => x !== slug);
    setBusy(true);
    c.saveFavorites(mine, what === 'hide' || what === 'unhide' ? hide : undefined).finally(() => setBusy(false));
  };
  return (
    <button type="button" className="sp-act sp-star" aria-pressed={fav !== undefined} aria-label={label} title={label} disabled={busy} onClick={act}>
      <Icon name={fav?.pinned || hidden ? 'pin' : 'star'} size={14} />
    </button>
  );
}

/** The act beside a space that puts it out of sight, or brings it back. */
function HideButton({ c, slug, name, hidden }: { readonly c: PanelCtx; readonly slug: string; readonly name: string; readonly hidden: boolean }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const label = `${hidden ? 'Show' : 'Hide'} ${name}${hidden ? ' in your Spaces' : ' from your Spaces'}`;
  const act = (): void => {
    const h = c.frame.shell.prefs['spaces.hidden'];
    const no = (x: string): boolean => x !== slug;
    const next = { hide: h.hide.filter(no), show: h.show.filter(no) };
    (hidden ? next.show : next.hide).push(slug);
    setBusy(true);
    send('PUT', '/api/v1/me/prefs', { 'spaces.hidden': next })
      .then(() => refreshFrame(client))
      .finally(() => setBusy(false));
  };
  return (
    <button type="button" className="sp-act sp-hide" aria-label={label} title={label} disabled={busy} onClick={act}>
      <Icon name={hidden ? 'eye' : 'eyeoff'} size={14} />
    </button>
  );
}

/** A space's row with its acts, then its lines when it is the open space; `lead` draws in place of its tile. Its areas, a person's Restricted or a space's Legal and Security (VAN-2025, VAN-2033), are lines inside it. */
function SpaceRow({ c, w, cls, lead, label, hidden = false, areas = [] }: { readonly c: PanelCtx; readonly w: FrameWorkspace; readonly cls?: string; readonly lead?: ReactNode; readonly label?: string; readonly hidden?: boolean; readonly areas?: readonly FrameWorkspace[] }) {
  const inArea = areas.find((a) => c.open === a.slug);
  const open = c.open === w.slug || inArea !== undefined;
  // The reader's own space always sits first, so it takes no star (VAN-5034).
  const star = c.frame.user.favorites && !hidden && cls !== 'sp-you' && !c.beyond;
  const hide = lead === undefined && !c.beyond;
  const name = label ?? w.name;
  const spaces = c.frame.shell.spaces;
  const lines = inArea ? { ...c, node: undefined } : c;
  // A thing Sprout made, dropped here, is kept in this space (VAN-5042 point 11).
  const keep = useKeepHere(w.slug, name);
  return (
    <>
      <div className={`side-row${star && hide ? ' two' : ''}`} {...keep.props} data-drop={keep.over ? 'over' : undefined} data-open={open || undefined}>
        <a className={`nv sp-row${cls ? ` ${cls}` : ''}`} href={`/w/${encodeURIComponent(w.slug)}`} title={name} {...cur(c.open === w.slug && c.node === undefined)}>
          {lead ?? <SpaceTile slug={w.slug} name={w.name} />}
          <span className="t">{name}</span>
        </a>
        {hide ? <HideButton c={c} slug={w.slug} name={w.name} hidden={hidden} /> : null}
        {star ? <StarButton c={c} slug={w.slug} name={w.name} hidden={c.hidden.has(w.slug)} /> : null}
      </div>
      {open ? (
        <SpaceLines
          c={lines}
          w={w}
          s={spaces[w.slug]}
          inner={
            areas.length ? (
              // An area is a part of its space: shown while the space or the area is open.
              <>
                {areas.map((a) => (
                  <Line key={a.slug} lead={<Icon name="lock" size={14} />} label={a.name} href={`/w/${encodeURIComponent(a.slug)}`} on={inArea === a && c.node === undefined}>
                    {inArea === a ? <SpaceLines c={c} w={a} s={spaces[a.slug]} /> : null}
                  </Line>
                ))}
              </>
            ) : undefined
          }
        />
      ) : null}
    </>
  );
}

const SCOPE_ICON: Record<string, IconName> = { organization: 'org', department: 'users', team: 'users' };

/** One heading and the spaces under it: the heading is the scope's team space, or plain when it has none in sight. */
function Group({ c, g }: { readonly c: PanelCtx; readonly g: PanelGroup }) {
  const name = g.scope?.name ?? 'Other spaces';
  return (
    <div className="spx-grp">
      {g.head ? (
        <SpaceRow c={c} w={g.head} cls="sp-head" label={name} areas={c.areas[g.head.slug] ?? []} />
      ) : (
        <div className="spx-scope" title={name}>
          <Icon name={SCOPE_ICON[g.scope?.kind ?? ''] ?? 'spaces'} size={14} />
          <span className="t">{name}</span>
        </div>
      )}
      {g.rows.length ? (
        <div className="grp-rows">
          {g.rows.map((w) => (
            <SpaceRow key={w.slug} c={c} w={w} areas={c.areas[w.slug] ?? []} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The form that makes a new team workspace, and opens its members to invite people. */
function NewWorkspace() {
  const [say, setSay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = (e: React.FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    setBusy(true);
    setSay(null);
    send<{ slug: string }>('POST', '/api/v1/workspaces', { name })
      .then((j) => navigate(`/settings/spaces/${encodeURIComponent(j.slug)}#sp-members`))
      .catch((x: Error) => {
        setSay(x.message);
        setBusy(false);
      });
  };
  return (
    <details className="new-ws">
      <summary className="nv">
        <Icon name="plus" size={14} />
        <span className="t">New team space</span>
      </summary>
      <form onSubmit={submit}>
        <label className="sr-only" htmlFor="new-ws-name">
          Space name
        </label>
        <input className="field" id="new-ws-name" name="name" maxLength={200} placeholder="Space name" autoComplete="off" required />
        <p className="f-hint">You own it. Invite people next.</p>
        <WriteError text={say ?? null} />
        <button className="btn primary sm" disabled={busy}>
          Make it
        </button>
      </form>
    </details>
  );
}

/** A list this short opens by itself; a manager of many owners has a longer one, folded. */
const STAKES_OPEN = 5;

function StakeSpace({ w, here }: { readonly w: { readonly slug: string; readonly name: string }; readonly here: boolean }) {
  return <Line lead={<Icon name="layers" size={14} />} label={w.name} href={`/w/${encodeURIComponent(w.slug)}`} on={here} />;
}

/** The spaces the reader is a stakeholder of (VAN-3155): each opens on its queue and its roadmap, and has nothing under it. */
function StakeSpaces({ frame, open }: { readonly frame: FrameModel; readonly open: string | undefined }) {
  const all = frame.shell.stakes;
  if (!all?.length) return null;
  return (
    <details className="tn spx-beyond" open={all.length <= STAKES_OPEN || all.some((w) => w.slug === open)}>
      <summary className="spx-sec rule">
        <Icon name="right" size={12} className="tw" />
        <span className="t">You are a stakeholder</span>
        <span className="ct">{all.length}</span>
      </summary>
      <nav className="spx-list" aria-label="Spaces you are a stakeholder of">
        {all.map((w) => (
          <StakeSpace key={w.slug} w={w} here={w.slug === open} />
        ))}
      </nav>
    </details>
  );
}

/** The panel; `open` is the space the page is in. */
export function SpacesPanel({ frame, open, node, onClose, onCreate }: { readonly frame: FrameModel; readonly open: string | undefined; readonly node: FrameNode | undefined; readonly onClose: () => void; readonly onCreate: (o: { readonly space?: string }) => void }) {
  const client = useQueryClient();
  const [filter, setFilter] = useState('');
  const state = frame.user.favorites;
  const bySlug = new Map(frame.workspaces.map((w) => [w.slug, w]));
  const favs = new Map<string, FavMark>();
  if (state) for (const f of favoriteList(state, new Set(bySlug.keys()))) favs.set(f.slug, f);
  const saveFavorites = async (mine: readonly string[], hidden?: readonly string[]): Promise<void> => {
    await send('PUT', '/api/v1/me/favorites', { mine, ...(hidden ? { hidden } : {}) }).catch(() => undefined);
    await refreshFrame(client);
  };
  const hand = frame.shell.prefs['spaces.hidden'];
  const p = panelGroups(frame.workspaces, frame.shell.spaces, frame.shell.scopes, hand, open);
  // Spaces beyond the reader's own list every one, mirrors too: none starts hidden (VAN-3203).
  const across = panelGroups(frame.beyond, frame.shell.spaces, frame.shell.scopes, { hide: [], show: frame.beyond.map((w) => w.slug) }, open);
  const c: PanelCtx = { frame, ...(open ? { open } : {}), ...(node ? { node } : {}), favs, hidden: new Set(state?.setting.hideable ? state.own.hidden : []), saveFavorites, onCreate, areas: p.areas };
  const box = useRef<HTMLElement>(null);
  useFollowHere(box, `${location.pathname}${location.search} ${open ?? ''} ${node ?? ''}`);
  return (
    <aside ref={box} className="spaces" id="spaces" aria-label="Spaces" data-filter={filter.trim().toLowerCase() || undefined}>
      <div className="spx-head">
        <b>Spaces</b>
        <RailTips>
          <RailTip
            label={
              <>
                Hide Spaces <kbd>[</kbd>
              </>
            }
            render={<button type="button" className="ib spx-close" aria-label="Hide Spaces" onClick={onClose} />}
          >
            <Icon name="panelClose" size={16} />
          </RailTip>
        </RailTips>
      </div>
      <label className="spx-filter">
        <Icon name="search" size={14} />
        <input type="search" placeholder="Filter by title" aria-label="Filter spaces by title" data-spaces-filter value={filter} onChange={(e) => setFilter(e.target.value)} />
      </label>
      <Filtered q={filter.trim().toLowerCase()}>
        {p.yours ? (
          <nav className="spx-list" aria-label="Your space">
            <SpaceRow c={c} w={p.yours} cls="sp-you" lead={<PersonFace who={frame.user.who} size="sm" />} label="Your space" areas={p.area ? [{ ...p.area, name: AREA_NAME }] : []} />
            {/* Away from your own space, its Journal stays one press away (VAN-5080). */}
            {open !== p.yours.slug && open !== p.area?.slug && frame.shell.spaces[p.yours.slug]?.journal ? (
              <div className="tree">
                <JournalLine href={`/w/${encodeURIComponent(p.yours.slug)}?tab=journal`} on={false} today={frame.shell.spaces[p.yours.slug]?.today === true} />
              </div>
            ) : null}
          </nav>
        ) : null}
        {frame.shell.prefs['panel.starred'] === 'hide' ? null : <StarredSpaces c={c} bySlug={bySlug} />}
        <div className="spx-sec rule">All spaces</div>
        <nav className="spx-list spx-groups" aria-label="Spaces">
          {p.groups.map((g, i) => (
            <Group key={g.scope?.id ?? i} c={c} g={g} />
          ))}
          {p.hidden.length ? (
            <details className="tn spx-hidden">
              <summary className="nv">
                <Icon name="eye" size={14} />
                <span className="t">Show hidden</span>
                <span className="ct">{p.hidden.length}</span>
              </summary>
              <div className="grp-rows">
                {p.hidden.map((w) => (
                  <SpaceRow key={w.slug} c={c} w={w} hidden />
                ))}
              </div>
            </details>
          ) : null}
        </nav>
        {across.groups.length ? (
          <details className="tn spx-beyond" open={open !== undefined && frame.beyond.some((w) => w.slug === open)}>
            <summary className="spx-sec rule">
              <Icon name="right" size={12} className="tw" />
              <span className="t">Across the org</span>
              <span className="ct">{frame.beyond.length}</span>
            </summary>
            <nav className="spx-list spx-groups" aria-label="Across the org">
              {across.groups.map((g, i) => (
                <Group key={g.scope?.id ?? i} c={{ ...c, areas: across.areas, beyond: true }} g={g} />
              ))}
            </nav>
          </details>
        ) : null}
        <StakeSpaces frame={frame} open={open} />
      </Filtered>
      <div className="spx-foot">
        {frame.user.makesWorkspaces ? <NewWorkspace /> : null}
        <details className="agent-pop">
          <summary className="nv">
            <Icon name="code" size={14} />
            <span className="t">Connect an agent</span>
            <Icon name="chevron" size={14} />
          </summary>
          <AgentBox a={frame.agents} />
        </details>
      </div>
    </aside>
  );
}

/** The panel's rows under the filter: a row whose words lack it hides, and every fold opens while it is set. */
function Filtered({ q, children }: { readonly q: string; readonly children: ReactNode }) {
  const at = (el: HTMLDivElement | null): void => {
    if (!el) return;
    el.querySelectorAll<HTMLElement>('.nv').forEach((n) => {
      const row = (n.closest('.side-row') as HTMLElement | null) ?? n;
      row.hidden = !!q && n.tagName !== 'SUMMARY' && !(n.textContent ?? '').toLowerCase().includes(q);
    });
    el.querySelectorAll<HTMLDetailsElement>('details.tn').forEach((d) => {
      if (q) {
        d.dataset['was'] ??= String(d.open);
        d.open = true;
      } else if (d.dataset['was']) {
        d.open = d.dataset['was'] === 'true';
        delete d.dataset['was'];
      }
    });
  };
  return (
    <div className="spx-rows" ref={at} key={q}>
      {children}
    </div>
  );
}
