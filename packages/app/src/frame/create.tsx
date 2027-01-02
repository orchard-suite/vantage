/**
 * Create (VAN-5017): C anywhere but in a field, "+ New" in the top bar, or
 * the bottom bar's round button. Title first, then what it is (an item of
 * any kind the reader may file in, a record in a registry they write, a
 * page, a diagram, or a whiteboard), and the space. An item may go straight to the
 * reader's agents. It writes through the hub's own APIs and opens what it
 * made. The full diagram editor and Import stay one link away. A project
 * (VAN-0007) is a name and a starter, in a new space or one the reader
 * writes; the hub writes the kinds behind it.
 */
import { WriteError } from '../kit/controls.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StartFrom, useTemplates } from './create-template.tsx';
import type { OfferedTemplate } from '../../../hub/src/documents/page-templates.ts';
import { docYaml, type CreateSpace } from '../../../hub/src/web/create-model.ts';
import { PROJECT_STARTERS, type ProjectStarter } from '../../../hub/src/tracking/project-starters.ts';
import { Icon } from '../kit/icon.tsx';
import { Seal, SpaceTile } from '../kit/marks.tsx';
import { MenuButton } from '../kit/controls.tsx';
import { send } from '../lib/api.ts';
import { Field } from '../views/desk-stage-needs.tsx';
import { navigate } from '../lib/router.ts';

export type CreateAs = 'item' | 'record' | 'page' | 'diagram' | 'board' | 'project';

/** What opens create: the space to start in, what to make, and, from a link (VAN-5076), what it starts filled in with. */
export interface CreateOpen {
  readonly space?: string;
  readonly form?: CreateAs;
  /** The folder of that space a new page or diagram is filed in, by its id. */
  readonly folder?: string;
  /** The work type of a new item, by its address. */
  readonly kind?: string;
  readonly title?: string;
  readonly desc?: string;
  /** Labels the new item takes from where it was added, such as the column of a board. */
  readonly labels?: Readonly<Record<string, string>>;
  /** The thing of the catalog a new item is about: the target its link takes, and its name. */
  readonly about?: { readonly target: string; readonly title: string };
  /** What to do with the new item's key in place of opening its page. */
  readonly made?: (key: string) => Promise<void>;
}

const FORMS: readonly (readonly [CreateAs, string, ReactNode])[] = [
  ['item', 'Item', <Icon key="i" name="board" size={14} />],
  ['record', 'Record', <Seal key="r" />],
  ['page', 'Page', <Icon key="p" name="page" size={14} />],
  ['diagram', 'Diagram', <Icon key="d" name="diagram" size={14} />],
  ['board', 'Whiteboard', <Icon key="b" name="sticky" size={14} />],
  ['project', 'Project', <Icon key="j" name="layers" size={14} />],
];

const PLACEHOLDER: Record<CreateAs, string> = { board: 'What the board is for, in a sentence', item: 'Add a description, what done looks like', record: 'The decision in a sentence or two', page: 'The first words of the page', diagram: 'What the diagram shows', project: 'Add a description, what done looks like' };
const NEW_SPACE: CreateSpace = { slug: '', name: 'A new space', kinds: [], registries: [], starters: [] };

/** One choice: what picking it sends, its name, and the short code shown before the name when it has one (a registry's prefix, a category's digit; a kind has none). */
interface Keyed {
  readonly value: string;
  readonly name: string;
  readonly code?: string;
}

/** A pick among a space's kinds, registries, or categories; a space with none says so. */
function Pick({ label, list, cur, space, onPick }: { readonly label: string; readonly list: readonly Keyed[]; readonly cur: string; readonly space: string; readonly onPick: (v: string) => void }) {
  if (!list.length)
    return (
      <span className="f-hint">
        {space} has no {label}
      </span>
    );
  const at = list.find((k) => k.value === cur) ?? list[0]!;
  return (
    <MenuButton
      label={label}
      ariaLabel={label}
      align="left"
      current={
        <>
          {at.code ? <span className="key">{at.code}</span> : null} {at.name}
        </>
      }
      items={list.map((k) => ({ label: k.name, value: k.value, checked: k.value === at.value, ...(k.code ? { lead: <span className="key">{k.code}</span> } : {}) }))}
      onPick={onPick}
    />
  );
}

/** Where a project, an item, a record, or a document lands once made; null when whoever asked for it stays where they are. */
async function make(o: { form: CreateAs; title: string; desc: string; space: string; kind: string; /** It is a request, which goes to its type's owner, never to whoever asks (VAN-3155). */ asks: boolean; reg: string; cat: string; as: string; who: 'self' | 'agent'; agent: string | undefined; starter: ProjectStarter; labels: Readonly<Record<string, string>>; about: string | undefined; made: CreateOpen['made']; folder: string | undefined; template: OfferedTemplate | undefined; key: string }): Promise<string | null> {
  const ws = encodeURIComponent(o.space);
  if (o.form === 'project') {
    const j = await send<{ space: string; kinds: { kind: string }[] }>('POST', '/api/v1/projects', { name: o.title, starter: o.starter, ...(o.space ? { space: o.space } : {}) });
    return `/w/${encodeURIComponent(j.space)}?tab=work&kind=${encodeURIComponent((j.kinds[0]?.kind ?? '').replace(/^[^/]*\//, ''))}`;
  }
  if (o.form === 'item') {
    const j = await send<{ key?: string; line?: string }>('PUT', '/api/v1/items', { kind: o.kind, title: o.title, ...(o.asks ? {} : { owner: 'me' }), ...(Object.keys(o.labels).length ? { labels: o.labels } : {}), ...(o.desc ? { body: o.desc } : {}), ...(o.about ? { about: [o.about] } : {}), ...(o.who === 'agent' && o.agent ? { delegate: o.agent } : {}) }, { 'idempotency-key': o.key });
    if (!j.key) throw new Error(j.line ?? 'Could not save. Try again.');
    if (o.made) {
      await o.made(j.key);
      return null;
    }
    return `/w/${ws}/work/${encodeURIComponent(j.key)}`;
  }
  if (o.form === 'record') {
    const j = await send<{ decision: { ref: string } }>('POST', `/api/v1/registries/${encodeURIComponent(o.reg)}/decisions${o.as ? `?as=${encodeURIComponent(o.as)}` : ''}`, { title: o.title, status: 'proposed', category: Number(o.cat), decidedOn: new Date().toLocaleDateString('en-CA'), context: '', decision: o.desc, consequences: '' });
    return `/w/${ws}/decisions/${encodeURIComponent(j.decision.ref)}`;
  }
  const j = await send<{ document: { slug: string } }>('POST', `/api/v1/workspaces/${ws}/documents`, { name: o.title, yaml: docYaml(o.form, o.title, o.desc, o.form === 'page' ? o.template : undefined), message: 'Created in Vantage', ...(o.folder ? { folder: o.folder } : {}), ...(o.as ? { as: o.as } : {}) });
  return `/w/${ws}/${encodeURIComponent(j.document.slug)}`;
}

/** The dialog; absent when the reader can write nowhere. A project may start in a new space only for a reader the hub lets make one. */
export function Create({ spaces, makesSpaces, open, onClose }: { readonly spaces: readonly CreateSpace[]; readonly makesSpaces: boolean; readonly open: CreateOpen | null; readonly onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleAt = useRef<HTMLTextAreaElement>(null);
  const formAt = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState<CreateAs>('item');
  const [space, setSpace] = useState(spaces[0]?.slug ?? '');
  const [kind, setKind] = useState('');
  const [reg, setReg] = useState('');
  const [cat, setCat] = useState('');
  const [what, setWhat] = useState('');
  const [type, setType] = useState('');
  const [must, setMust] = useState<Readonly<Record<string, string>>>({});
  const [who, setWho] = useState<'self' | 'agent'>('self');
  // What a page starts from: the folder's own template until the person picks.
  const [from, setFrom] = useState<string>();
  const [starter, setStarter] = useState<ProjectStarter>(PROJECT_STARTERS[0].id);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [say, setSay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setSay(null);
      key.current = null;
      setFrom(undefined);
      const f = open.form ?? form;
      setForm(f);
      if (open.title !== undefined) setTitle(open.title);
      if (open.desc !== undefined) setDesc(open.desc);
      if (open.kind) setKind(open.kind);
      setType(open.labels?.['type'] ?? '');
      setMust({ ...open.labels });
      if (open.space && spaces.some((s) => s.slug === open.space)) setSpace(open.space);
      else if (f === 'project' && !open.space) setSpace(makesSpaces ? '' : (spaces[0]?.slug ?? ''));
      else if (f !== 'project' && !space) setSpace(spaces[0]?.slug ?? '');
      d.showModal?.();
      titleAt.current?.focus();
    } else if (!open && d.open) d.close();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!spaces.length) return null;
  const s = spaces.find((x) => x.slug === space) ?? NEW_SPACE;
  // A list its owner closed takes nothing new.
  const lists = s.kinds.filter((x) => !x.closed);
  const kindRow = lists.find((x) => x.address === kind) ?? lists[0];
  const k = kindRow?.address ?? '';
  // Work says what it is before it is made (VAN-3211): the person picks, and nothing is picked for them.
  const types = form === 'item' ? kindRow?.types : undefined;
  const typed = types?.find((t) => t.name === type);
  // The fields its kind says a new one is never made without (VAN-3175 point 5).
  const fields = (form === 'item' && kindRow?.must) || [];
  // Hand to an agent shows only where a delegation covers the kind, so an agent will start (VAN-5043).
  const starts = kindRow?.starts;
  const handing = who === 'agent' && !!starts;
  // A request goes to whoever answers for its type, unless its asker takes it on with their agent (VAN-3155).
  const asks = kindRow?.job === 'request' && !handing;
  const r = s.registries.find((x) => x.prefix === reg) ?? s.registries[0];
  const cats: Keyed[] = r ? r.categories.map((c) => ({ value: String(c.digit), code: String(c.digit), name: c.name })) : [];
  const c = cats.find((x) => x.value === cat)?.value ?? cats[0]?.value ?? '';
  // A page, a diagram, or a record made in an area of a space says what it is, one of the kinds the area holds (VAN-2040).
  const holds = s.holds && (form === 'page' || form === 'diagram' || form === 'board' || form === 'record') ? s.holds : undefined;
  const held = holds?.find((x) => x.kind === what) ?? holds?.[0];
  const folder = open?.space === space ? open.folder : undefined;
  const { templates, folder: folders } = useTemplates(form === 'page' ? space : '', folder);
  const startsFrom = templates.find((t) => t.ref === (from ?? folders));
  const blocked = (form === 'item' && !k) || (form === 'record' && !r) || (form !== 'project' && !space) || (holds !== undefined && !held);
  const pickForm = (f: CreateAs): void => {
    setForm(f);
    if (f !== 'project' && !space) setSpace(spaces[0]?.slug ?? '');
  };
  const submit = (e?: React.FormEvent): void => {
    e?.preventDefault();
    const t = title.trim();
    if (!t) {
      setSay('Give it a title first.');
      titleAt.current?.focus();
      return;
    }
    if (types && !typed) {
      setSay('Pick what it is first.');
      formAt.current?.querySelector<HTMLButtonElement>('#create-type button')?.focus();
      return;
    }
    const left = fields.find((f) => !must[f.name]?.trim());
    if (left) {
      setSay(`Fill in ${left.title} first.`);
      formAt.current?.querySelector<HTMLElement>(`[data-must="${left.name}"] .field`)?.focus();
      return;
    }
    setBusy(true);
    setSay(null);
    key.current ??= crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`;
    make({ form, title: t, desc: desc.trim(), space, kind: k, asks, reg: r?.prefix ?? '', cat: c, as: held?.kind ?? '', who: handing ? 'agent' : 'self', agent: starts?.agent, starter, labels: { ...(open?.labels ?? {}), ...(typed ? { type: typed.name } : {}), ...Object.fromEntries(fields.map((f) => [f.name, must[f.name]!.trim()])) }, about: open?.about?.target, made: open?.made, folder, template: startsFrom, key: key.current })
      .then((href) => {
        setTitle('');
        setDesc('');
        setFrom(undefined);
        setBusy(false);
        setType('');
        setMust({});
        onClose();
        if (href !== null) navigate(href);
      })
      .catch((x: Error) => {
        setSay(x.message);
        setBusy(false);
      });
  };
  const keys = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Enter') return;
    if (e.metaKey || e.ctrlKey || (e.target as HTMLTextAreaElement).name === 'title') {
      e.preventDefault();
      formAt.current?.requestSubmit();
    }
  };
  const starterOf = PROJECT_STARTERS.find((x) => x.id === starter) ?? PROJECT_STARTERS[0];
  return (
    <dialog className="create" id="create" aria-label="Create" ref={dialog} onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <form className="sheet" data-form={form} noValidate ref={formAt} onSubmit={submit} onKeyDown={keys}>
        <div className="sh">
          <MenuButton
            label="Space"
            ariaLabel="Space"
            align="left"
            current={
              <>
                {space ? <SpaceTile slug={s.slug} name={s.name} /> : null}
                {s.name}
              </>
            }
            items={[...(makesSpaces && form === 'project' ? [{ label: 'A new space', value: '', checked: space === '', icon: 'plus' as const }] : []), ...spaces.map((x) => ({ label: x.name, value: x.slug, checked: x.slug === space, lead: <SpaceTile slug={x.slug} name={x.name} /> }))]}
            onPick={setSpace}
          />
          <span className="crumb-sep" aria-hidden="true">
            <Icon name="right" size={12} />
          </span>
          <div className="seg vt-seg typeseg" role="group" aria-label="What to create">
            {FORMS.map(([id, label, icon]) => (
              <button key={id} type="button" aria-pressed={form === id} onClick={() => pickForm(id)}>
                {icon}
                {label}
              </button>
            ))}
          </div>
          <span className="sp" />
          <button type="button" className="ib" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <label className="sr-only" htmlFor="create-title">
          Title
        </label>
        <textarea className="tt" id="create-title" name="title" rows={1} maxLength={300} placeholder={form === 'project' ? 'Project name' : 'Title'} required ref={titleAt} value={title} onChange={(e) => setTitle(e.target.value)} />
        <label className="sr-only" htmlFor="create-desc">
          Description
        </label>
        <textarea className="desc" id="create-desc" name="desc" rows={2} maxLength={20000} placeholder={form === 'page' && startsFrom ? 'What the page is about, in a sentence or two' : PLACEHOLDER[form]} value={desc} onChange={(e) => setDesc(e.target.value)} />
        <div className="chips">
          {form === 'item' ? <Pick label="kinds of work" list={lists.map((x) => ({ value: x.address, name: x.name }))} cur={k} space={s.name} onPick={setKind} /> : null}
          {types ? (
            <div className="whoseg" id="create-type" role="group" aria-label="What it is">
              {types.map((t) => (
                <button key={t.name} type="button" aria-pressed={typed === t} onClick={() => setType(t.name)}>
                  {t.text}
                </button>
              ))}
            </div>
          ) : null}
          {typed?.asks ? (
            <span className="f-hint">
              {typed.text} asks a few things more.{' '}
              <a className="link" href={`/request/${encodeURIComponent(s.slug)}${open?.about ? `?about=${encodeURIComponent(open.about.target)}` : ''}`} onClick={onClose}>
                Fill in its form
              </a>
            </span>
          ) : null}
          {form === 'record' ? <Pick label="decision registries" list={s.registries.map((x) => ({ value: x.prefix, code: x.prefix, name: x.name }))} cur={r?.prefix ?? ''} space={s.name} onPick={setReg} /> : null}
          {form === 'record' && r ? <Pick label="categories" list={cats} cur={c} space={s.name} onPick={setCat} /> : null}
          {form === 'item' && open?.about ? <span className="f-hint">{`It is about ${open.about.title}.`}</span> : null}
          {holds ? <Pick label="kinds it holds" list={holds.map((x) => ({ value: x.kind, name: x.kind }))} cur={held?.kind ?? ''} space={s.name} onPick={setWhat} /> : null}
        </div>
        {fields.length ? (
          <div className="sg-needs">
            {fields.map((f) => (
              <label key={f.name} className="sg-need" data-must={f.name}>
                <span className="sg-nl">{f.title}</span>
                <Field i={{ ...f, need: `label:${f.name}`, kind: 'label' }} value={must[f.name] ?? ''} set={(v) => setMust((o) => ({ ...o, [f.name]: v }))} />
              </label>
            ))}
          </div>
        ) : null}
        {form === 'page' ? <StartFrom templates={templates} at={startsFrom} onPick={setFrom} /> : null}
        {held ? <p className="f-hint">{`It is ${held.means}. Keep it in the space unless it must be hidden.`}</p> : null}
        {form === 'item' && starts ? (
          <div className="who">
            <div className="who-h">
              <b>Who does it</b>
              <div className="whoseg" role="group" aria-label="Who does it">
                <button type="button" aria-pressed={who === 'self'} onClick={() => setWho('self')}>
                  <Icon name="user" size={14} />
                  {kindRow?.job === 'request' ? 'The team' : 'I do it'}
                </button>
                <button type="button" aria-pressed={who === 'agent'} onClick={() => setWho('agent')}>
                  <Icon name="floor" size={14} />
                  Hand to {starts.name}
                </button>
              </div>
            </div>
            <p className="f-hint">{who === 'agent' ? `You own it. ${starts.name} picks it up and starts.` : asks ? 'It goes to whoever answers for these requests.' : 'You own it. Nobody works on it until someone picks it up.'}</p>
          </div>
        ) : null}
        {form === 'item' && s.starters.length ? (
          <p className="f-hint">
            Or start a plan like one you ran before:{' '}
            {s.starters.map((x, i) => (
              <span key={x.key}>
                {i ? ', ' : ''}
                <a className="link" href={`/w/${encodeURIComponent(s.slug)}/work/${encodeURIComponent(x.key)}#stamp-title`} onClick={onClose}>
                  {x.title}
                </a>
              </span>
            ))}
            .
          </p>
        ) : null}
        {form === 'project' ? (
          <div className="who">
            <div className="who-h">
              <b>Start from</b>
              <div className="whoseg" role="group" aria-label="Start from">
                {PROJECT_STARTERS.map((x) => (
                  <button key={x.id} type="button" aria-pressed={starter === x.id} onClick={() => setStarter(x.id)}>
                    {x.name}
                  </button>
                ))}
              </div>
            </div>
            <p className="f-hint">{starterOf.blurb} The hub sets up what it needs; nobody writes a file.</p>
          </div>
        ) : null}
        {form === 'diagram' ? (
          <div className="who">
            <p className="f-hint">
              Starts with one box to change.{' '}
              <a className="link" href={`/new?in=${encodeURIComponent(space)}`} data-full onClick={onClose}>
                Open the full editor
              </a>{' '}
              or{' '}
              <a className="link" href={`/import/${encodeURIComponent(space)}`} onClick={onClose}>
                import a drawing
              </a>{' '}
              instead.
            </p>
          </div>
        ) : null}
        <WriteError text={say ?? null} />
        <div className="sf">
          <span className="sp" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={blocked || busy}>
            {form === 'item' && handing ? 'Create and hand off' : form === 'project' ? 'Start project' : 'Create'}
            <kbd>⌘↵</kbd>
          </button>
        </div>
      </form>
    </dialog>
  );
}
