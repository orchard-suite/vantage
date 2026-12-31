/**
 * The Library (VAN-5017, VAN-5044): one list of what the organization knows
 * and decided. Shared documents that changed today, the records decided
 * lately, then the rest, newest first; the reader's own pages sit apart so
 * they never bury the shared ones. The views and the query bar across the
 * top narrow it with the item query's words (VAN-3042); narrowed to one
 * space it is that space's Docs, with its folders. Documents draw as rows
 * or as tiles with their pictures.
 */
import { EmptyState } from '../kit/empty-state.tsx';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { FORM_WORD, SHOW_NONE, asides, docUrl, libraryHref, narrowed, plural, sections, type LibraryDoc, type LibraryModel, type LibraryRecord, type LibrarySpace, type LibraryFolder } from '../../../hub/src/web/library-model.ts';
import { STANDING_WORDS, bundleHref, type BundleCard } from '../../../hub/src/bundles/cards.ts';
import { shortDay } from '../../../hub/src/day.ts';
import { Icon } from '../kit/icon.tsx';
import { InBar, PageHeader, SpaceTile } from '../kit/marks.tsx';
import { MenuButton, useDismiss } from '../kit/controls.tsx';
import { usePhone } from '../frame/page-bar.ts';
import { FORM_ICON } from '../frame/spaces.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { useKeepHere } from '../lib/thing-drag.ts';
import { DocRow, DocTile } from './doc-card.tsx';
import { useTemplates } from '../frame/create-template.tsx';
import { LibraryTabs } from './library-tabs.tsx';
import { libraryTabs } from '../../../hub/src/web/files-model.ts';
import { FilterBarView, FilterPop, ViewsStrip } from './work-bars.tsx';

type Model = ViewOf<'library'>;

/** One group of the list: its heading, what it holds in a few words, and its rows. */
function Group({ id, title, hint, children }: { readonly id: string; readonly title: string; readonly hint: string; readonly children: ReactNode }) {
  return (
    <section className="lgrp" aria-labelledby={`lg-${id}`}>
      <h2 className="lgrp-h" id={`lg-${id}`}>
        {title} <span>{hint}</span>
      </h2>
      {children}
    </section>
  );
}

/** Documents as rows or as tiles, as the look asks, each naming the space that holds it. */
function Rows({ docs, m }: { readonly docs: readonly LibraryDoc[]; readonly m: LibraryModel }) {
  const spaces = new Map(m.spaces.map((s) => [s.slug, s]));
  const Each = m.query.look === 'tiles' ? DocTile : DocRow;
  return (
    <ul className={m.query.look === 'tiles' ? 'ltiles' : 'lrows'}>
      {docs.map((d) => {
        const w = spaces.get(d.space);
        const folders = w?.author ? (m.query.space === w.slug ? (m.folders ?? []) : []) : undefined;
        return <Each key={d.id} d={d} spaceName={w?.name ?? d.space} folders={folders} restricted={w?.restricted ?? false} />;
      })}
    </ul>
  );
}

/** A record decided lately, as a row: its mark, its title, its key and registry, and the day. */
function RecordRow({ r, today }: { readonly r: LibraryRecord; readonly today: string }) {
  return (
    <li className="lr">
      <a className="lr-main" href={r.href}>
        <span className="lr-ico lr-rec">
          <Icon name="record" size={15} />
        </span>
        <span className="lr-b">
          <span className="lr-name">{r.title}</span>
          <span className="lr-m">
            <span className="key">{r.ref}</span>
            <span>{r.registry}</span>
          </span>
        </span>
        <span className="lr-when">{shortDay(r.on, today)}</span>
      </a>
    </li>
  );
}

/** Starred: the starred documents and spaces as small tiles, one star for any kind of thing. */
function StarredStrip({ m }: { readonly m: LibraryModel }) {
  const bySlug = new Map(m.spaces.map((s) => [s.slug, s]));
  const spaces = m.starredSpaces.map((s) => bySlug.get(s)).filter((s): s is LibrarySpace => s !== undefined);
  const docs = m.documents.filter((d) => d.starred);
  const n = spaces.length + docs.length;
  if (!n) return null;
  return (
    <section className="lstar" aria-labelledby="lstar-h">
      <div className="lstar-h">
        <Icon name="star" size={14} />
        <h2 id="lstar-h">Starred</h2>
        <span className="ct">{n}</span>
        <span className="hint hide-s">one star for any kind of thing</span>
        <span className="sp" />
        {docs.length ? (
          <a className="link" href={libraryHref(m.query, { query: 'is: starred' })}>
            Starred documents
          </a>
        ) : null}
      </div>
      <div className="lstar-row">
        {docs.slice(0, 8).map((d) => (
          <a key={d.id} className="st" href={docUrl(d.space, d.slug)}>
            <Icon name={FORM_ICON[d.form]} size={14} />
            <span>
              <b>{d.name}</b>
              <span>
                {FORM_WORD[d.form]} in {bySlug.get(d.space)?.name ?? d.space}
              </span>
            </span>
          </a>
        ))}
        {spaces.slice(0, 8).map((s) => (
          <a key={s.slug} className="st" href={`/w/${encodeURIComponent(s.slug)}`}>
            <SpaceTile slug={s.slug} name={s.name} />
            <span>
              <b>{s.name}</b>
              <span>Space</span>
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

/** The bundles the reader reads, stewards, or may ask for; nothing when there are none. */
function BundleStrip({ cards }: { readonly cards: readonly BundleCard[] }) {
  if (!cards.length) return null;
  return (
    <section className="lstar lbund" aria-labelledby="lbund-h">
      <div className="lstar-h">
        <Icon name="layers" size={14} />
        <h2 id="lbund-h">Bundles</h2>
        <span className="ct">{cards.length}</span>
        <span className="hint hide-s">chosen knowledge shared across spaces</span>
      </div>
      <div className="lstar-row">
        {cards.map((c) => (
          <a key={c.slug} className="st" href={bundleHref(c.slug)}>
            <Icon name="layers" size={14} />
            <span>
              <b>{c.name}</b>
              <span>
                {STANDING_WORDS[c.standing]}
                {c.public ? ', public' : ''}
                {c.line ? `: ${c.line}` : ''}
              </span>
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

/** A one-field form that sends its name and then goes on. */
function NameForm({ label, value, button, onSend }: { readonly label: string; readonly value?: string; readonly button: string; readonly onSend: (name: string) => Promise<unknown> }) {
  const { say } = useActs();
  const [busy, setBusy] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '');
    setBusy(true);
    onSend(name)
      .catch((x: Error) => say(x.message))
      .finally(() => setBusy(false));
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <input className="field" name="name" maxLength={80} defaultValue={value} placeholder={value === undefined ? label : undefined} aria-label={label} required />
      <button className={`btn sm${value === undefined ? ' primary' : ''}`} disabled={busy}>
        {button}
      </button>
    </form>
  );
}

/** Moves the open folder into another, or to the top: every folder but itself and those inside it. */
function MoveFolder({ api, current, folders }: { readonly api: string; readonly current: LibraryFolder; readonly folders: readonly LibraryFolder[] }) {
  const { refresh, say } = useActs();
  const [busy, setBusy] = useState(false);
  const places = folders.filter((f) => !current.tree.includes(f.id) && f.id !== current.parent);
  if (!places.length && current.parent === null) return null;
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const to = String(new FormData(e.currentTarget).get('parent') ?? '');
    setBusy(true);
    send('PATCH', `${api}/${encodeURIComponent(current.id)}`, { parent: to === TOP ? null : to })
      .then(refresh)
      .catch((x: Error) => say(x.message))
      .finally(() => setBusy(false));
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <select className="field" name="parent" aria-label="Move the folder into" required defaultValue="">
        <option value="" disabled>
          Move into...
        </option>
        {current.parent !== null ? <option value={TOP}>The top</option> : null}
        {places.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
      <button className="btn sm" disabled={busy}>
        Move
      </button>
    </form>
  );
}

/** The value that moves a folder to the top: no folder id is empty. */
const TOP = '';

/** The page template a folder gives its pages: their fields, and how a new one starts. The hub's list is asked for when an author opens the folder. */
function TemplateOf({ api, space, current }: { readonly api: string; readonly space: string; readonly current: LibraryFolder }) {
  const { refresh, say } = useActs();
  const [busy, setBusy] = useState(false);
  const { templates } = useTemplates(space);
  const own = current.template;
  const pick = (ref: string): void => {
    setBusy(true);
    send('PATCH', `${api}/${encodeURIComponent(current.id)}`, { template: ref || null })
      .then(refresh)
      .catch((x: Error) => say(x.message))
      .finally(() => setBusy(false));
  };
  return (
    <label className="inline-form">
      Page template
      <select className="field" title="Its pages carry the template's fields, and a new page starts from it" disabled={busy} value={own ?? ''} onChange={(e) => pick(e.target.value)}>
        <option value="">{current.parent === null ? 'None' : 'The template of the folder above'}</option>
        {own && !templates.some((t) => t.ref === own) ? <option value={own}>{own}</option> : null}
        {templates.map((t) => (
          <option key={t.ref} value={t.ref}>
            {t.title}
          </option>
        ))}
      </select>
    </label>
  );
}

/** What the list leaves out: archived documents, and those for agents, each one press away. */
function Asides({ m }: { readonly m: LibraryModel }) {
  const n = asides(m);
  if (m.query.show || m.query.error || !(n.archived + n.agents)) return null;
  return (
    <p className="f-hint">
      Not listed here:{' '}
      {n.archived ? (
        <a className="link" href={libraryHref(m.query, { show: 'archived' })}>
          {n.archived} archived
        </a>
      ) : null}
      {n.archived && n.agents ? ' and ' : ''}
      {n.agents ? (
        <a className="link" href={libraryHref(m.query, { show: 'agents' })}>
          {n.agents} for agents only
        </a>
      ) : null}
      .
    </p>
  );
}

/** The folders behind one button that names the open one. It opens on a press, and when a thing is dragged over it, so a folder can take the drop. */
function FolderMenu({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  const id = useId();
  useDismiss(open, () => setOpen(false), at);
  return (
    <span className="pop-at" ref={at} onDragEnter={() => setOpen(true)}>
      <button type="button" className="selbtn" aria-label={`Folder: ${label}`} aria-expanded={open} {...(open ? { 'aria-controls': id } : {})} onClick={() => setOpen(!open)}>
        <span className="lbl">{label}</span>
        <Icon name="chevron" size={12} />
      </button>
      {open ? (
        <div className="pop help-pop open folders" id={id} role="dialog" aria-label="Folders">
          {children}
        </div>
      ) : null}
    </span>
  );
}

/** The narrowed space's folders: every document, each folder, and for an author a new one, a rename, a move, and a removal. */
function FolderBar({ m, w, count }: { readonly m: LibraryModel; readonly w: LibrarySpace; readonly count: number }) {
  const { refresh, say } = useActs();
  const folders = m.folders ?? [];
  if (!folders.length && !w.author) return null;
  const api = `/api/v1/workspaces/${encodeURIComponent(w.slug)}/folders`;
  const all = libraryHref(m.query, { folder: undefined });
  const current = folders.find((f) => f.id === m.query.folder);
  const chip = (href: string, icon: 'grid' | 'layers', label: string, n: number, on: boolean, key: string) => (
    <a key={key} className={`chip${on ? ' on' : ''}`} href={href} {...(on ? { 'aria-current': 'page' as const } : {})}>
      <Icon name={icon} size={13} />
      {label}
      <span className="n">{n}</span>
    </a>
  );
  const remove = (): void => {
    if (!current) return;
    send('DELETE', `${api}/${encodeURIComponent(current.id)}`)
      .then(() => navigate(all))
      .catch((x: Error) => say(x.message));
  };
  return (
    <FolderMenu label={current?.leaf ?? 'Every folder'}>
      <div className="folder-chips" role="group" aria-label="Folders">
        {chip(all, 'grid', 'Every document', count, !m.query.folder, '')}
        {folders.map((f) => (w.author ? <FolderDrop key={f.id} space={w.slug} folder={f.id} name={f.name}>{chip(libraryHref(m.query, { folder: f.id }), 'layers', f.name, f.count, f.id === m.query.folder, f.id)}</FolderDrop> : chip(libraryHref(m.query, { folder: f.id }), 'layers', f.name, f.count, f.id === m.query.folder, f.id)))}
        {w.author ? (
          <details className="new-folder">
            <summary className="chip">
              <Icon name="plus" size={13} />
              New folder
            </summary>
            <NameForm label="Folder name" button="Make it" onSend={(name) => send('POST', api, { name }).then(refresh)} />
          </details>
        ) : null}
      </div>
      {w.author && current ? (
        <div className="folder-manage">
          <NameForm key={current.id} label="Rename the folder" value={current.leaf} button="Rename" onSend={(name) => send('PATCH', `${api}/${encodeURIComponent(current.id)}`, { name }).then(refresh)} />
          <TemplateOf key={`from-${current.id}`} api={api} space={w.slug} current={current} />
          <MoveFolder key={`move-${current.id}`} api={api} current={current} folders={folders} />
          <NameForm key={`in-${current.id}`} label={`New folder in ${current.leaf}`} button="Make it" onSend={(name) => send('POST', api, { name, parent: current.id }).then(refresh)} />
          <button className="btn ghost sm" type="button" onClick={remove}>
            <Icon name="trash" size={14} />
            Remove folder
          </button>
          <span className="f-hint">Removing a folder keeps its documents in the space.</span>
        </div>
      ) : null}
    </FolderMenu>
  );
}

/** List or Tiles: how the documents draw. */
function LookSeg({ m }: { readonly m: LibraryModel }) {
  const look = (to: LibraryModel['query']['look'], text: string) => (
    <a href={libraryHref(m.query, { look: to })} {...(m.query.look === to ? { 'aria-current': 'page' as const } : {})}>
      {text}
    </a>
  );
  return (
    <span className="seg" role="group" aria-label="How documents draw">
      {look('list', 'List')}
      {look('tiles', 'Tiles')}
    </span>
  );
}

export function LibraryView({ view: m }: { readonly view: Model }) {
  const { act } = useActs();
  const q = m.query;
  const kept = narrowed(m);
  const s = sections(m, kept);
  const here = q.space ? m.spaces.find((x) => x.slug === q.space) : undefined;
  const writable = here?.author ? here : (m.spaces.find((x) => x.author && x.mine) ?? m.spaces.find((x) => x.author));
  // A new document made while a folder is open goes in it, as a page where the folder names a page template.
  const into = here?.author ? m.folders?.find((f) => f.id === q.folder) : undefined;
  const inHere = here ? m.documents.filter((d) => d.space === here.slug && !d.aside).length : 0;
  const filtered = Boolean(q.kind || q.space || q.show || q.folder || q.mine || q.updated || q.words.length || q.error);
  const today = m.todayStart.slice(0, 10);
  const mine = m.spaces.find((x) => x.mine);
  const ownToday = s.own.filter((d) => d.updatedAt >= m.todayStart).length;
  const empty = !s.today.length && !s.records.length && !s.earlier.length && !s.own.length;
  const phone = usePhone();
  const tabs = libraryTabs('shared', m.files ?? false);
  const store = here ? `/api/v1/workspaces/${encodeURIComponent(here.slug)}/export` : '';
  const make = writable ? (
    <button type="button" className="btn sm" onClick={() => act(`create:${into?.template ? 'page' : 'diagram'}:${writable.slug}${into ? `:${into.id}` : ''}`)}>
      <Icon name="plus" size={14} />
      New document
    </button>
  ) : null;
  const actions = (
    <>
      {here ? null : <LibraryTabs tabs={tabs} />}
      {here ? (
        <a className="btn sm" href={store} download data-full>
          <Icon name="export" size={14} />
          Download all
        </a>
      ) : null}
      {here?.author ? (
        <a className="btn sm" href={`/import/${encodeURIComponent(here.slug)}`}>
          <Icon name="import" size={14} />
          Import
        </a>
      ) : null}
      {make}
    </>
  );
  const sub = here ? [`${plural(inHere, 'document')} in ${here.name}`, <a key="all" className="link" href="/library">Every space</a>] : [];
  return (
    <div className="libpage">
      <PageHeader tile={{ form: here ? 'docs' : 'library' }} title={here ? 'Docs' : 'Library'} bar sub={sub} actions={phone ? undefined : actions} />
      {phone ? <InBar>{make}</InBar> : null}
      <div className="pline lib-line">
        {phone && !here ? <MenuButton label="Library" ariaLabel="Library" align="left" items={tabs.map((t) => ({ label: t.label, href: t.href, checked: t.current === true }))} /> : null}
        <ViewsStrip v={m.views} />
        {here ? <FolderBar m={m} w={here} count={inHere} /> : null}
        {phone ? <FilterPop f={m.bar} bare /> : <FilterBarView f={m.bar} />}
        <LookSeg m={m} />
        {phone && here ? <MenuButton label="More" align="right" items={[{ label: 'Download all', href: store, download: true, icon: 'export' }, ...(here.author ? [{ label: 'Import', href: `/import/${encodeURIComponent(here.slug)}`, icon: 'import' as const }] : [])]} /> : null}
      </div>
      <div className="libgrid">
        <div className="lib-main">
          {filtered ? null : <StarredStrip m={m} />}
          {filtered ? null : <BundleStrip cards={m.bundles} />}
          {s.today.length ? (
            <Group id="today" title="Today" hint={here ? 'changed today' : 'changed today in spaces you share'}>
              <Rows docs={s.today} m={m} />
            </Group>
          ) : null}
          {s.records.length ? (
            <Group id="decided" title="Decided lately" hint="records, newest first">
              <ul className="lrows">
                {s.records.map((r) => (
                  <RecordRow key={r.ref} r={r} today={today} />
                ))}
              </ul>
            </Group>
          ) : null}
          {s.earlier.length ? (
            <Group id="earlier" title={q.sort === 'name' ? 'By name' : s.today.length ? 'Earlier' : 'Lately'} hint={q.show === 'starred' ? 'starred' : q.show === 'shared' ? 'shared with you' : q.show === 'archived' ? 'archived, each still opens' : q.show === 'agents' ? 'for agents only' : here ? `in ${here.name}` : 'in spaces you share'}>
              <Rows docs={s.earlier} m={m} />
            </Group>
          ) : null}
          {s.own.length ? (
            <Group id="own" title="Your own" hint="kept apart, so they never bury the shared ones">
              <details className="lown">
                <summary>
                  <b>{s.own.length}</b>
                  <span>{`${s.own.length === 1 ? 'page' : 'pages'} in your own space${ownToday ? `, ${ownToday} changed today` : ''}`}</span>
                  {mine ? (
                    <a className="btn sm" href={libraryHref(q, { space: mine.slug })}>
                      Open your space
                    </a>
                  ) : null}
                </summary>
                <Rows docs={s.own} m={m} />
              </details>
            </Group>
          ) : null}
          <Asides m={m} />
          {!empty ? null : !m.documents.length && !m.records.length ? (
            <EmptyState spot="library" size="l" />
          ) : (
            <div className="lempty">
              <b>{q.error ? 'This query does not read.' : q.show ? SHOW_NONE[q.show][0] : 'Nothing matches this query.'}</b>
              <p>{q.show && !q.error ? SHOW_NONE[q.show][1] : 'Take a filter off the bar, or try another view.'}</p>
              <a className="btn sm" href="/library">
                Show everything
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** A folder that keeps a thing Sprout made, dropped on its chip (VAN-5042 point 11). */
function FolderDrop({ space, folder, name, children }: { readonly space: string; readonly folder: string; readonly name: string; readonly children: ReactNode }) {
  const keep = useKeepHere(space, `the folder ${name}`, folder);
  return (
    <span className="folder-drop" {...keep.props} data-drop={keep.over ? 'over' : undefined}>
      {children}
    </span>
  );
}
