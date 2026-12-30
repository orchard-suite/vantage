/** The acts a sheet offers: at its head as buttons, on a row as a few quiet words, each opening its short form where it needs one. */
import { useState, type ReactNode } from 'react';
import { VIEW_AS_PATH } from '../../../../hub/src/auth/view-as-paths.ts';
import type { SheetAct } from '../../../../hub/src/web/admin-pane/shape.ts';
import type { Act, Roster } from '../../../../hub/src/web/sprout-console/blocks.ts';
import { useDo, useReads, type Doing } from '../sprout-console/do.ts';
import { ConsoleForm } from '../sprout-console/form.tsx';
import { PopButton } from './pop.tsx';

const TOOLS_URL = '/api/v1/admin/tools';

/** The call that gives tools to people or teams, or takes them back. */
export const giving = (who: readonly string[], what: { readonly give: readonly string[] } | { readonly take: readonly string[] | 'all' }, confirm?: string): Doing => ({ method: 'POST', url: TOOLS_URL, body: { who, ...what }, ...(confirm ? { confirm } : {}) });

/** What an act calls when it is pressed, for one that is a single call. */
function callOf(a: Act): Doing | undefined {
  if (a.kind === 'call') return { method: a.method, url: a.url, ...(a.body === undefined ? {} : { body: a.body }), ...(a.confirm ? { confirm: a.confirm } : {}), ...(a.done ? { done: a.done } : {}) };
  if (a.kind === 'switch') return { method: a.method, url: a.url, body: a.on ? a.bodyOff : a.bodyOn, ...(a.confirm ? { confirm: a.confirm } : {}) };
  return undefined;
}
const labelOf = (a: Act): string => (a.kind === 'switch' ? `Turn ${a.label} ${a.on ? 'off' : 'on'}` : 'label' in a ? a.label : '');

export function CallText({ call, label, className }: { readonly call: Doing; readonly label: string; readonly className?: string }) {
  const { busy, run } = useDo();
  const reads = useReads();
  return (
    <button type="button" className={className} disabled={busy || reads} onClick={() => void run(call)}>
      {label}
    </button>
  );
}

function Once({ a, className }: { readonly a: Act; readonly className?: string }) {
  const call = callOf(a);
  if (a.kind === 'link')
    return (
      <a className={className} href={a.href}>
        {a.label}
      </a>
    );
  return call ? <CallText call={call} label={labelOf(a)} {...(className ? { className } : {})} /> : null;
}

/** Every act of a sheet's head, and what the open one shows under them. */
export function HeadActs({ acts, roster }: { readonly acts: readonly SheetAct[]; readonly roster: Roster }) {
  const [at, setAt] = useState<number | null>(null);
  const reads = useReads();
  const open = at === null ? undefined : acts[at];
  const button = (a: SheetAct, i: number): ReactNode => {
    const cls = `btn sm${'main' in a && a.main ? ' primary' : ''}`;
    if (a.kind === 'menu')
      return (
        <PopButton key={i} label={a.label}>
          {a.items.map((x, k) => (
            <Once key={k} a={x} />
          ))}
        </PopButton>
      );
    if (a.kind === 'as')
      return (
        <form key={i} method="post" action={VIEW_AS_PATH} data-full>
          <input type="hidden" name="person" value={a.person} />
          <button className={cls}>{a.label}</button>
        </form>
      );
    if (a.kind === 'form' || a.kind === 'details')
      return (
        <button key={i} type="button" className={cls} disabled={a.kind === 'form' && reads} aria-expanded={at === i} onClick={() => setAt(at === i ? null : i)}>
          {a.label}
        </button>
      );
    return <Once key={i} a={a} className={cls} />;
  };
  return (
    <>
      {acts.length ? <div className="acts">{acts.map(button)}</div> : null}
      {open?.kind === 'form' ? <ConsoleForm key={at} form={open.form} roster={roster} onClose={() => setAt(null)} /> : null}
      {open?.kind === 'details' ? (
        <div className="under">
          {open.rows.map((r) => (
            <div key={r.label} className="r">
              <i />
              <span className="nm">{r.label}</span>
              <span className="mut">{r.now}</span>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** A row of a sheet: its mark, its name, what is so of it, and its one act; a form opens under it. */
export function SheetLine({ mark, name, line, tone, act, dim, roster = {} }: { readonly mark: ReactNode; readonly name: ReactNode; readonly line?: ReactNode; readonly tone?: 'bad' | 'warn' | undefined; readonly act?: Act | ReactNode; readonly dim?: boolean; readonly roster?: Roster }) {
  const [open, setOpen] = useState(false);
  const reads = useReads();
  const a = isAct(act) ? act : undefined;
  const form = a?.kind === 'form' ? a : undefined;
  return (
    <>
      <div className="r">
        {mark}
        <span className={dim ? 'nm mut' : 'nm'}>{name}</span>
        <span className={tone ?? 'mut'}>{line}</span>
        {form ? (
          reads ? null : (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
              {form.label}
            </button>
          )
        ) : a ? (
          <Once a={a} className="lnk" />
        ) : (
          (act as ReactNode)
        )}
      </div>
      {form && open ? <ConsoleForm form={form.form} roster={roster} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
const isAct = (a: Act | ReactNode): a is Act => typeof a === 'object' && a !== null && 'kind' in a;
