/**
 * Orrery's self-service actions on a dashboard (VAN-5058 point 8): one
 * action a person pinned, or the list of every action they may run, each
 * with Run. Run opens the action's form in a dialog when the hub draws it
 * (`hub/src/catalog/form.ts`), and asks Orrery for the run in the person's
 * name; any other form opens in Orrery. What the run did shows in place,
 * with a link to it in Orrery.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ActionForm, OrreryAction, OrreryActions, Unread } from '../../../hub/src/web/today-model.ts';
import { isUnread } from '../../../hub/src/web/today-model.ts';
import { whenText } from '../../../hub/src/day.ts';
import type { WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { Icon } from '../kit/icon.tsx';
import { Time } from '../kit/time.tsx';
import { CatalogField, catalogInputs, type CatalogInputs } from '../kit/catalog-fields.tsx';
import { get } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { Head } from './frame.tsx';
import { Missing } from './pinned.tsx';

/** A run's state as a person says it, and its tone. */
function runWord(state: string): { readonly text: string; readonly tone: 'ok' | 'bad' | 'wait' } {
  if (state === 'succeeded') return { text: 'Done', tone: 'ok' };
  if (state === 'failed') return { text: 'Failed', tone: 'bad' };
  if (state === 'declined') return { text: 'Declined', tone: 'bad' };
  if (state === 'cancelled') return { text: 'Cancelled', tone: 'bad' };
  if (state === 'pending' || state === 'waiting' || state === 'approval') return { text: 'Waits for approval', tone: 'wait' };
  return { text: 'Running', tone: 'wait' };
}

function Last({ a }: { readonly a: OrreryAction }) {
  if (!a.last) return <span className="oa-last">Never run</span>;
  const w = runWord(a.last.state);
  const when = <Time at={a.last.at}>{whenText(a.last.at)}</Time>;
  return (
    <span className={`oa-last oa-${w.tone}`}>
      {a.last.href ? <a href={a.last.href}>{w.text}</a> : w.text}, {when}
    </span>
  );
}

type Ran = { readonly state: string; readonly message: string; readonly link?: string };

/** The form an action runs with, in a dialog: its inputs, what it runs on, a check when it asks for one, and what the run did. */
export function RunDialog({ id, title, close }: { readonly id: string; readonly title: string; readonly close: () => void }) {
  const at = useRef<HTMLDialogElement>(null);
  const w = useWrite();
  const { refresh } = useActs();
  const [form, setForm] = useState<ActionForm | string | undefined>();
  const [check, setCheck] = useState<{ readonly target?: string; readonly inputs: CatalogInputs } | undefined>();
  const [ran, setRan] = useState<Ran | undefined>();
  useEffect(() => {
    at.current?.showModal();
    const stop = new AbortController();
    get<ActionForm>(`/api/v1/orrery/actions/${encodeURIComponent(id)}`, stop.signal)
      .then(setForm)
      .catch((err: unknown) => stop.signal.aborted || setForm((err as Error).message || 'Orrery did not answer; try again.'));
    return () => stop.abort();
  }, [id]);
  const ask = (target: string | undefined, inputs: CatalogInputs): void => {
    void w.run<Ran>('POST', `/api/v1/orrery/actions/${encodeURIComponent(id)}/run`, { ...(target ? { target } : {}), inputs }, async (r) => {
      setRan(r);
      setCheck(undefined);
      await refresh();
    });
  };
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (typeof form !== 'object' || !form.fields) return;
    const target = String(new FormData(e.currentTarget).get('target') ?? '') || undefined;
    const inputs = catalogInputs(e.currentTarget, form.fields);
    if (form.confirm) setCheck({ ...(target ? { target } : {}), inputs });
    else ask(target, inputs);
  };
  const f = typeof form === 'object' ? form : undefined;
  return (
    <dialog className="pin-dlg oa-dlg" aria-label={`Run ${title}`} ref={at} onClose={close} onClick={(e) => e.target === at.current && close()}>
      <div className="pin-sheet">
        <header>
          <h2>{title}</h2>
          <button type="button" className="btn sm ghost" aria-label="Close" onClick={close}>
            <Icon name="close" size={14} />
          </button>
        </header>
        {f?.description ? <p className="oa-what">{f.description}</p> : null}
        {form === undefined ? <p className="pin-wait">Reading its form in Orrery</p> : null}
        {typeof form === 'string' ? <p className="wg-miss">{form}</p> : null}
        {ran ? (
          <div className={`oa-ran oa-${runWord(ran.state).tone}`} role="status">
            <b>{runWord(ran.state).text}.</b> {ran.message}
            {ran.link ? (
              <a href={ran.link} target="_blank" rel="noopener">
                See the run in Orrery
                <Icon name="out" size={12} />
              </a>
            ) : null}
            <span className="oa-acts">
              <button type="button" className="btn sm" onClick={close}>
                Done
              </button>
            </span>
          </div>
        ) : f && !f.fields ? (
          <div className="oa-out">
            <p>Its form asks for more than this page draws. Orrery opens it with every rule it holds.</p>
            {f.href ? (
              <a className="btn sm primary" href={f.href} target="_blank" rel="noopener">
                Open its form in Orrery
                <Icon name="out" size={12} />
              </a>
            ) : null}
          </div>
        ) : f && check ? (
          <div className="oa-check">
            <p>Check what you filled in. It runs as you, and is hard to undo.{f.approval ? ' It waits for approval before it starts.' : ''}</p>
            <dl>
              {check.target ? (
                <div>
                  <dt>Runs on</dt>
                  <dd>{f.targets?.find((t) => t.id === check.target)?.title ?? check.target}</dd>
                </div>
              ) : null}
              {(f.fields ?? []).map((x) => (
                <div key={x.name}>
                  <dt>{x.label}</dt>
                  <dd>{check.inputs[x.name] === undefined ? 'Empty' : typeof check.inputs[x.name] === 'boolean' ? (check.inputs[x.name] ? 'Yes' : 'No') : String(check.inputs[x.name])}</dd>
                </div>
              ))}
            </dl>
            <span className="oa-acts">
              <button type="button" className="btn sm" onClick={() => setCheck(undefined)}>
                Change it
              </button>
              <button type="button" className="btn sm primary" disabled={w.busy} onClick={() => ask(check.target, check.inputs)}>
                <Icon name="play" size={12} />
                Run it
              </button>
            </span>
          </div>
        ) : f ? (
          <form className="ap-act oa-form" onSubmit={submit}>
            {f.targets ? (
              <label className="ap-in" htmlFor={`oa-${id}-target`}>
                <span>Runs on</span>
                <select className="field" id={`oa-${id}-target`} name="target" required>
                  <option value="">Pick what it runs on</option>
                  {f.targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {(f.fields ?? []).map((x, i) => (
              <CatalogField key={x.name} f={x} id={`oa-${id}-${i}`} />
            ))}
            <span className="oa-acts">
              {f.approval ? <span className="oa-note">It waits for approval before it starts.</span> : null}
              <button className="btn sm primary" disabled={w.busy}>
                <Icon name="play" size={12} />
                {f.confirm ? 'Check and run' : 'Run'}
              </button>
            </span>
          </form>
        ) : null}
        {w.error ? (
          <p className="wg-miss" role="alert">
            {w.error}
          </p>
        ) : null}
      </div>
    </dialog>
  );
}

function RunButton({ a, primary }: { readonly a: OrreryAction; readonly primary?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={primary ? 'btn sm primary' : 'btn sm'} aria-label={`Run ${a.title}`} onClick={() => setOpen(true)}>
        <Icon name="play" size={12} />
        Run
      </button>
      {open ? <RunDialog id={a.id} title={a.title} close={() => setOpen(false)} /> : null}
    </>
  );
}

export function ActionWidget({ data, size }: { readonly data: OrreryAction | Unread; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="action" size={size} icon="play" why={data.missing} />;
  return (
    <section className={`wg wg-ins wg-pin wg-action wg-${size}`} aria-label={data.title}>
      <Head kind="action" size={size} icon="play" title={data.group ?? 'Orrery action'} {...(data.href ? { more: { href: data.href, text: 'Open in Orrery' } } : {})} />
      <p className="wg-pt">{data.title}</p>
      {data.description ? <p className="oa-what">{data.description}</p> : null}
      <div className="oa-foot">
        <Last a={data} />
        <RunButton a={data} primary />
      </div>
    </section>
  );
}

export function ActionsWidget({ data, size }: { readonly data: OrreryActions | Unread; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="actions" size={size} icon="grid" why={data.missing} />;
  const cut = data.total - data.actions.length;
  // Orrery lists them by section; large, each section is a block of its own, its rows in columns.
  const sections: { name?: string; actions: OrreryAction[] }[] = [];
  for (const a of data.actions) {
    const last = sections.at(-1);
    if (size === 'l' && last?.name !== (a.group ?? 'Other')) sections.push({ name: a.group ?? 'Other', actions: [a] });
    else if (last) last.actions.push(a);
    else sections.push({ actions: [a] });
  }
  return (
    <section className={`wg wg-ins wg-pin wg-actions wg-${size}`} aria-label="Your Orrery actions">
      <Head kind="actions" size={size} icon="grid" count={data.total} {...(data.href ? { more: { href: data.href, text: 'Open in Orrery' } } : {})} />
      {data.actions.length ? (
        <div className="oa-blocks">
          {sections.map((s) => (
          <div key={s.name ?? ''} className="oa-block">
            {s.name ? <p className="oa-sec">{s.name}</p> : null}
            <ul className="oa-list">
              {s.actions.map((a) => (
                <li key={a.id} className="oa-row">
                  <span className="oa-t">
                    <span className="oa-name">{a.title}</span>
                    <Last a={a} />
                  </span>
                  <RunButton a={a} />
                </li>
              ))}
            </ul>
          </div>
          ))}
        </div>
      ) : (
        <p className="wg-miss">Orrery has no action you may run.</p>
      )}
      {cut > 0 && data.href ? (
        <a className="wg-all" href={data.href}>
          {`${cut} more in Orrery`}
          <Icon name="right" size={12} />
        </a>
      ) : null}
    </section>
  );
}
