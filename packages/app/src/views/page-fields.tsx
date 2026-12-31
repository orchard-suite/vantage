/**
 * What a page says about itself (VAN-3046), on one line under its title:
 * the fields its template and its folder's define, and when it was last
 * updated. A page with no field filled in says it on its title's own row. Details opens every field; an author fills them in there,
 * archives the page, names the one that takes its place, or keeps it for
 * agents. A page out of its space's list says so on a line of its own.
 */
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { PageFacts, ShownField, ShownPage, ShownValue } from '../../../hub/src/pages/fields.ts';
import { calendarDay, dayOf, nearDay } from '../../../hub/src/day.ts';
import { Switch, useDismiss } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { Time } from '../kit/time.tsx';
import { useActs } from '../lib/acts.tsx';
import { get, send } from '../lib/api.ts';
import { said } from './file-parts.tsx';

/** What the hub says of a document's pages; `read` asks it again. A read that failed keeps what the page showed. */
export function useFacts(document: string): { readonly facts: PageFacts | undefined; readonly read: () => void; readonly set: (facts: PageFacts) => void } {
  const [at, setAt] = useState<{ readonly of: string; readonly facts: PageFacts }>();
  const last = useRef(0);
  const read = useCallback((): void => {
    const mine = ++last.current;
    get<PageFacts>(`/api/v1/pages/fields?document=${encodeURIComponent(document)}`).then(
      (facts) => mine === last.current && setAt({ of: document, facts }),
      () => undefined,
    );
  }, [document]);
  useEffect(() => {
    read();
    return () => void last.current++;
  }, [read]);
  const set = useCallback((facts: PageFacts) => (last.current++, setAt({ of: document, facts })), [document]);
  return { facts: at?.of === document ? at.facts : undefined, read, set };
}

/** How many filled fields the line shows; the rest are in Details. */
const ON_LINE = 4;

const Link = ({ to, children }: { readonly to: string | undefined; readonly children: ReactNode }) => (to ? <a href={to}>{children}</a> : <>{children}</>);

/** One value: a day in the reader's words, a link, or a person, with who they are where there is room. */
function Value({ v, type, whole }: { readonly v: ShownValue; readonly type: ShownField['type']; readonly whole: boolean }) {
  if (type === 'date' && !Number.isNaN(Date.parse(v.text))) return <Time at={v.text}>{calendarDay(v.text)}</Time>;
  return (
    <>
      <Link to={v.url}>{v.text}</Link>
      {whole && v.role ? `, ${v.role}` : null}
      {whole && v.manager ? (
        <>
          , reports to <Link to={v.manager.url}>{v.manager.name}</Link>
        </>
      ) : null}
    </>
  );
}

/** A field's values, one after another; a field that names one person says their role and manager too. */
function Values({ f, most }: { readonly f: ShownField; readonly most?: number }) {
  const shown = most === undefined ? f.values : f.values.slice(0, most);
  const left = f.values.length - shown.length;
  return (
    <>
      {shown.map((v, i) => (
        <span key={`${i} ${v.text}`}>
          {i ? ', ' : ''}
          <Value v={v} type={f.type} whole={most === undefined || f.values.length === 1} />
        </span>
      ))}
      {left ? ` and ${left} more` : ''}
    </>
  );
}

/** Several people, each on a line with their role and manager. */
const Whole = ({ f }: { readonly f: ShownField }) => (
  <ul className="pgf-who">
    {f.values.map((v, i) => (
      <li key={`${i} ${v.text}`}>
        <Value v={v} type={f.type} whole />
      </li>
    ))}
  </ul>
);

const Updated = ({ u }: { readonly u: NonNullable<ShownPage['updated']> }) => (
  <>
    <Time at={u.at}>{nearDay(dayOf(u.at))}</Time>
    {u.by ? ` by ${u.by}` : ''}
  </>
);

const PLACEHOLDER: Partial<Record<ShownField['type'], string>> = { person: 'Emails, with commas between', link: 'A key, space/page, or a web address, with commas between' };

/** The control that fills one field; who keeps the page is changed where the page says it. */
function Fill({ f }: { readonly f: ShownField }) {
  const id = useId();
  const raw = f.raw.join(', ');
  return (
    <div className="pgf-row">
      <label htmlFor={id}>{f.name}</label>
      <div>
        {f.type === 'owner' ? (
          <span id={id}>{f.values.length ? <Values f={f} /> : 'Nobody'}</span>
        ) : f.type === 'choice' ? (
          <select className="field" id={id} name={f.id} defaultValue={raw}>
            <option value="">Not set</option>
            {f.wrong ? <option value={raw}>{raw}</option> : null}
            {(f.choices ?? []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        ) : (
          <input className="field" id={id} name={f.id} type={f.type === 'date' && !f.wrong ? 'date' : 'text'} defaultValue={raw} placeholder={PLACEHOLDER[f.type]} />
        )}
        {f.type === 'owner' ? <p>Change it from the mark beside the title.</p> : null}
        {f.wrong ? <p className="warn">{f.wrong}.</p> : null}
        {f.type === 'person' && f.values.some((v) => v.person) ? (
          <Whole f={f} />
        ) : null}
      </div>
    </div>
  );
}

/** Splits what an author typed into the values a field holds. */
const typed = (f: ShownField, text: string): string | string[] | null => {
  const all = f.type === 'person' || f.type === 'link' ? text.split(/[,\s]+/).filter(Boolean) : text.trim() ? [text.trim()] : [];
  return all.length === 0 ? null : all.length === 1 ? all[0]! : all;
};

/** What stands under the title: a notice for a document out of its space's list, then the open page's facts, on the title's row (`stamp`) when there is no field to show. */
export function PageFields({ document, view, stamp, facts, read, set, saved }: { readonly stamp: HTMLElement; readonly document: string; readonly view: string | undefined; /** Told of each version this saved. */ readonly saved: (version: string) => void } & ReturnType<typeof useFacts>) {
  const { say } = useActs();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const at = useRef<HTMLDivElement>(null);
  const shut = useCallback(() => setOpen(false), []);
  useDismiss(open, shut, at);
  useEffect(shut, [view, shut]);
  if (!facts) return null;
  const page = facts.pages.find((p) => p.view === view);
  const write = (body: Record<string, unknown>, done: string): void => {
    setBusy(true);
    send<PageFacts>('PATCH', '/api/v1/pages/fields', { document, ...body })
      .then(
        (next) => {
          set(next);
          shut();
          saved(next.version);
          say(done);
        },
        (e: unknown) => {
          say(said(e));
          read();
        },
      )
      .finally(() => setBusy(false));
  };
  const notice = facts.archived || facts.agents ? <Notice facts={facts} busy={busy} write={write} /> : null;
  if (!page) return notice;
  const filled = page.fields.filter((f) => f.values.length);
  const shown = filled.slice(0, ON_LINE);
  const fill = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const changed = page.fields.flatMap((f) => {
      const text = form.get(f.id);
      return f.type === 'owner' || typeof text !== 'string' || text.trim() === f.raw.join(', ') ? [] : [[f.id, typed(f, text)] as const];
    });
    if (changed.length) write({ view: page.view, fields: Object.fromEntries(changed) }, 'Saved.');
    else shut();
  };
  const replace = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const by = String(new FormData(e.currentTarget).get('by') ?? '').trim().replace(/^https?:\/\/[^/]+\/w\//, '').replace(/[?#].*$/, '');
    if (by) write({ replacedBy: by }, 'Replaced. It is out of the list, and points to the new one.');
  };
  const line = (
    <div className={filled.length ? 'fc-at pgf-at' : 'fc-at pk-at pgf-at'} ref={at}>
      <p className="fc-line pgf-line">
        {shown.map((f) => (
          <span key={f.id} className={f.wrong ? 'warn' : undefined}>
            {f.name} <Values f={f} most={2} />
          </span>
        ))}
        {page.updated ? (
          <span className="pgf-when">
            Updated <Updated u={page.updated} />
          </span>
        ) : null}
        {facts.mayEdit || filled.length > shown.length || filled.some((f) => f.values.length > 1) ? (
          <button type="button" className="fc-line" aria-label="Details" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            <span className="pgf-word">
              Details
              <Icon name="chevron" size={12} />
            </span>
            <span className="pgf-dots">
              <Icon name="more" size={14} />
            </span>
          </button>
        ) : null}
      </p>
      {open ? (
        <div className="fc-pop pk-pop" id={id} role="dialog" aria-label="What this page says about itself">
          {page.updated && !filled.length ? (
            <p className="pgf-none pgf-last">
              Updated <Updated u={page.updated} />
            </p>
          ) : null}
          {facts.mayEdit ? (
            page.fields.length ? (
              <form className="pgf-form" onSubmit={fill}>
                {page.fields.map((f) => (
                  <Fill key={f.id} f={f} />
                ))}
                <div className="fc-acts">
                  <button type="submit" className="btn sm primary" disabled={busy}>
                    Save
                  </button>
                </div>
              </form>
            ) : (
              <p className="pgf-none">This page has no fields. Give its folder a page template in Docs, and its pages carry that template's fields.</p>
            )
          ) : (
            <dl className="pgf-form">
              {filled.map((f) => (
                <div key={f.id} className="pgf-row">
                  <dt>{f.name}</dt>
                  <dd>{f.type === 'person' && f.values.length > 1 ? <Whole f={f} /> : <Values f={f} />}</dd>
                </div>
              ))}
            </dl>
          )}
          {facts.mayEdit && !facts.archived ? (
            <div className="pk-who">
              <b>No longer in use?</b>
              <form onSubmit={replace}>
                <input className="field" name="by" aria-label="The page that takes its place" placeholder="The page that takes its place: space/page" />
                <button type="submit" className="btn sm" disabled={busy}>
                  Replace
                </button>
                <button type="button" className="btn sm" disabled={busy} onClick={() => write({ archived: true }, 'Archived. It is out of the list, and still opens here.')}>
                  Archive
                </button>
              </form>
            </div>
          ) : null}
          {facts.mayEdit ? (
            <div className="fc-keep">
              <Switch on={facts.agents} label="For agents only" disabled={busy} onFlip={(agents) => write({ agents }, agents ? 'For agents only. It is out of the list, and agents still read it.' : 'Back in the list for everyone.')} />
              <b>For agents only</b>
              <p>It leaves the list people browse. Agents still find it and read it.</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
  return (
    <>
      {notice}
      {filled.length ? line : createPortal(line, stamp)}
    </>
  );
}

/** One line that says a document is archived, what took its place, or that it is for agents. */
function Notice({ facts, busy, write }: { readonly facts: PageFacts; readonly busy: boolean; readonly write: (body: Record<string, unknown>, done: string) => void }) {
  const by = facts.replacedBy;
  return (
    <p className="fc-line pgf-notice" role="status">
      <Icon name={facts.archived ? 'inbox' : 'bee'} size={14} />
      <span>
        {!facts.archived ? (
          'For agents only. People browsing this space do not see it.'
        ) : by?.address ? (
          <>
            Archived. Read <a href={`/w/${by.address.split('/').map(encodeURIComponent).join('/')}`}>{by.title}</a> instead.
          </>
        ) : by ? (
          'Archived. Another page took its place, in a space you cannot open.'
        ) : (
          'Archived. It is kept as it was, and nobody keeps it right.'
        )}
      </span>
      {facts.mayEdit ? (
        <button type="button" className="btn sm" disabled={busy} onClick={() => (facts.archived ? write({ archived: false }, 'Back in use, and in the list again.') : write({ agents: false }, 'Back in the list for everyone.'))}>
          {facts.archived ? 'Put it back' : 'Show it to everyone'}
        </button>
      ) : null}
    </p>
  );
}
