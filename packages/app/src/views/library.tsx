/**
 * The Library (VAN-5017): every document the reader may open, grouped by
 * the space that holds it, as picture cards or rows. The kind, space,
 * owner, and show filters are the address; narrowed to one space it is
 * that space's Docs, with its folders.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { FORM_WORD, LIBRARY_FORMS, docUrl, groups, libraryHref, narrowed, plural, type LibraryDoc, type LibraryGroup, type LibraryModel, type LibrarySpace } from '../../../hub/src/web/library-model.ts';
import { STANDING_WORDS, bundleHref, type BundleCard } from '../../../hub/src/bundles/cards.ts';
import { Icon } from '../kit/icon.tsx';
import { PageHeader, SpaceTile } from '../kit/marks.tsx';
import { DisplayPop, MenuButton, Segmented } from '../kit/controls.tsx';
import { FORM_ICON } from '../frame/spaces.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { useKeepHere } from '../lib/thing-drag.ts';
import { DocCard, DocRow } from './doc-card.tsx';

type Model = ViewOf<'library'>;

/** One space's documents under its head: its tile, name, where it sits, how many, and the way into it. */
function Group({ g, m }: { readonly g: LibraryGroup; readonly m: LibraryModel }) {
  const { act } = useActs();
  const w = g.space;
  const folders = w.author ? (m.query.space === w.slug ? (m.folders ?? []) : []) : undefined;
  const open = `/w/${encodeURIComponent(w.slug)}`;
  return (
    <section className="lgroup" aria-label={w.name}>
      <div className="lg-head">
        <SpaceTile slug={w.slug} name={w.name} />
        <h2>
          <a href={open}>{w.name}</a>
        </h2>
        {w.path.length ? (
          <span className="lg-path hide-s">
            {w.path.map((n, i) => (
              <span key={i}>
                {i ? <> <Icon name="right" size={10} /> </> : null}
                {n}
              </span>
            ))}
          </span>
        ) : null}
        <span className="lg-ct">{plural(g.documents.length, 'document')}</span>
        <span className="sp" />
        <a className="btn sm" href={open}>
          Open space
        </a>
      </div>
      {m.query.layout === 'list' ? (
        <ul className="lrows">
          {g.documents.map((d) => (
            <DocRow key={d.id} d={d} folders={folders} restricted={w.restricted} />
          ))}
        </ul>
      ) : (
        <ul className="lcards">
          {g.documents.map((d) => (
            <DocCard key={d.id} d={d} folders={folders} restricted={w.restricted} />
          ))}
          {w.author ? (
            <li className="lc lc-new">
              <button type="button" onClick={() => act(`create:diagram:${w.slug}`)}>
                <Icon name="plus" size={16} />
                <span>
                  <b>New document</b>
                  <span>in {w.name}</span>
                </span>
              </button>
            </li>
          ) : null}
        </ul>
      )}
    </section>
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
          <a className="link" href={libraryHref(m.query, { show: 'starred' })}>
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

/** The narrowed space's folders: every document, each folder, and for an author a new one, a rename, and a removal. */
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
    <div className="folders">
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
          <NameForm key={current.id} label="Folder name" value={current.name} button="Rename" onSend={(name) => send('PATCH', `${api}/${encodeURIComponent(current.id)}`, { name }).then(refresh)} />
          <button className="btn ghost sm" type="button" onClick={remove}>
            <Icon name="trash" size={14} />
            Remove folder
          </button>
          <span className="f-hint">Removing a folder keeps its documents in the space.</span>
        </div>
      ) : null}
    </div>
  );
}

/** The filter row: the kinds with their counts, then space, owner, and what to show. */
function Filters({ m, kept }: { readonly m: LibraryModel; readonly kept: readonly LibraryDoc[] }) {
  const q = m.query;
  const count = (f: string): number => kept.filter((d) => d.form === f).length;
  const holding = new Set(m.documents.map((d) => d.space));
  const spaces = m.spaces.filter((s) => holding.has(s.slug)).sort((a, b) => a.name.localeCompare(b.name));
  const owners = [...new Set(m.documents.map((d) => d.owner).filter((o): o is string => Boolean(o)))].sort((a, b) => a.localeCompare(b));
  return (
    <div className="lfilters">
      <Segmented
        label="Type"
        options={[
          { label: `All ${kept.length}`, href: libraryHref(q, { kind: undefined }), pressed: !q.kind },
          ...LIBRARY_FORMS.filter((f) => count(f) || q.kind === f).map((f) => ({ label: `${FORM_WORD[f]} ${count(f)}`, icon: FORM_ICON[f], href: libraryHref(q, { kind: f }), pressed: q.kind === f })),
        ]}
      />
      <span className="sp" />
      {spaces.length > 1 || q.space ? (
        <MenuButton
          label={`Space: ${q.space ? (spaces.find((s) => s.slug === q.space)?.name ?? 'Any') : 'Any'}`}
          current={`Space: ${q.space ? (spaces.find((s) => s.slug === q.space)?.name ?? 'Any') : 'Any'}`}
          ariaLabel="Space"
          align="right"
          items={[{ label: 'In any space', href: libraryHref(q, { space: undefined }), checked: !q.space }, ...spaces.map((s) => ({ label: s.name, href: libraryHref(q, { space: s.slug }), checked: q.space === s.slug }))]}
        />
      ) : null}
      {owners.length > 1 || q.owner ? (
        <MenuButton
          label={`Owner: ${q.owner ?? 'Anyone'}`}
          current={`Owner: ${q.owner ?? 'Anyone'}`}
          ariaLabel="Owner"
          align="right"
          items={[{ label: 'Owned by anyone', href: libraryHref(q, { owner: undefined }), checked: !q.owner }, ...owners.map((o) => ({ label: o, href: libraryHref(q, { owner: o }), checked: q.owner === o }))]}
        />
      ) : null}
      <MenuButton
        label="Show"
        current={`Show: ${q.show === 'starred' ? 'Starred' : q.show === 'shared' ? 'Shared with me' : 'Everything'}`}
        ariaLabel="Show"
        align="right"
        items={[
          { label: 'Every document', href: libraryHref(q, { show: undefined }), checked: !q.show },
          { label: 'Starred', href: libraryHref(q, { show: 'starred' }), checked: q.show === 'starred' },
          { label: 'Shared with me', href: libraryHref(q, { show: 'shared' }), checked: q.show === 'shared' },
        ]}
      />
    </div>
  );
}

export function LibraryView({ view: m }: { readonly view: Model }) {
  const { act } = useActs();
  const q = m.query;
  const kept = narrowed(m);
  const listed = groups(m, kept);
  const spaceCount = new Set(m.documents.map((d) => d.space)).size;
  const here = q.space ? m.spaces.find((s) => s.slug === q.space) : undefined;
  const writable = here?.author ? here : (m.spaces.find((s) => s.author && s.mine) ?? m.spaces.find((s) => s.author));
  const inHere = here ? m.documents.filter((d) => d.space === here.slug).length : 0;
  const filtered = Boolean(q.kind || q.space || q.owner || q.show || q.folder);
  const newDoc = writable ? (
    <button type="button" className="btn sm" onClick={() => act(`create:diagram:${writable.slug}`)}>
      <Icon name="plus" size={14} />
      New document
    </button>
  ) : null;
  const actions = (
    <>
      {here ? (
        <a className="btn sm" href={`/api/v1/workspaces/${encodeURIComponent(here.slug)}/export`} download data-full>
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
      {newDoc}
      <DisplayPop>
        <div className="dp-row">
          <span className="caps">Sort</span>
          <Segmented
            label="Sort"
            options={[
              { label: 'Last changed', icon: 'clock', href: libraryHref(q, { sort: 'recent' }), pressed: q.sort === 'recent' },
              { label: 'Name', icon: 'sort', href: libraryHref(q, { sort: 'name' }), pressed: q.sort === 'name' },
            ]}
          />
        </div>
        <div className="dp-row">
          <span className="caps">Layout</span>
          <Segmented
            label="Layout"
            options={[
              { label: 'Cards', icon: 'grid', href: libraryHref(q, { layout: 'grid' }), pressed: q.layout === 'grid' },
              { label: 'List', icon: 'list', href: libraryHref(q, { layout: 'list' }), pressed: q.layout === 'list' },
            ]}
          />
        </div>
      </DisplayPop>
    </>
  );
  const sub = here
    ? [`${plural(inHere, 'document')} in ${here.name}`, <a key="all" className="link" href="/library">Every space</a>]
    : [`${plural(m.documents.length, 'document')} you can see`, spaceCount > 1 ? `in ${plural(spaceCount, 'space')}` : ''];
  return (
    <div className="libpage">
      <PageHeader tile={{ form: here ? 'docs' : 'library' }} title={here ? 'Docs' : 'Library'} sub={sub} actions={actions} />
      <Filters m={m} kept={kept} />
      {filtered ? null : <StarredStrip m={m} />}
      {filtered ? null : <BundleStrip cards={m.bundles} />}
      {here ? <FolderBar m={m} w={here} count={inHere} /> : null}
      {listed.length ? (
        listed.map((g) => <Group key={g.space.slug} g={g} m={m} />)
      ) : !m.documents.length ? (
        <div className="lempty">
          <b>No documents yet.</b>
          <p>Diagrams, pages, decks, and roadmaps show up here. Your agent can make one.</p>
          {writable ? (
            <button type="button" className="btn primary" onClick={() => act(`create:diagram:${writable.slug}`)}>
              <Icon name="plus" size={14} />
              New document
            </button>
          ) : null}
        </div>
      ) : (
        <div className="lempty">
          <b>{q.show === 'starred' ? 'No starred documents here.' : q.show === 'shared' ? 'Nothing shared with you here.' : 'Nothing matches these filters.'}</b>
          <p>{q.show === 'starred' ? 'Star a document from its card and it stays here, and in Starred in the Spaces panel.' : 'Try another kind or space.'}</p>
          <a className="btn sm" href="/library">
            Show everything
          </a>
        </div>
      )}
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
