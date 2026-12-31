/**
 * Orchestrate (VAN-3126, VAN-3180, VAN-0032, VAN-5044 point 4): find work,
 * put it in a plan, start it, and see it through, on one page of three
 * tabs. Plans holds the plans and who is at work, Work every open thing in
 * the one work list (worklist/list.tsx), and Map the same work as a
 * picture. One bar on top says whose work and which programs, for all
 * three; what is in view lives in the address. A person who leads no
 * program and has no agent reads their own work alone.
 */
import { usePhone } from '../frame/page-bar.ts';
import { useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { TAB_WORD, TABS, type OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import { dock } from '../frame/dock-store.ts';
import { useDismiss } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { BarTitle } from '../kit/marks.tsx';
import { get } from '../lib/api.ts';
import { navigate, useHere } from '../lib/router.ts';
import { inView, namesOf, pageAt, todayHere } from './orchestrate-model.ts';
import { Drop, hrefOf, Line, OzContext, Toast, useOz, useRuns, type Oz } from './orchestrate-kit.tsx';
import { GuideButton } from '../frame/guide-dock.tsx';
import { MapTab } from './orchestrate-map.tsx';
import { NewPlan } from './orchestrate-new.tsx';
import { StartHere } from './orchestrate-start.tsx';
import { PlansTab } from './orchestrate-plans.tsx';
import { useWhole } from './orchestrate-whole.ts';
import { picks } from './orchestrate-visit.ts';
import { WorkList } from './worklist/list.tsx';

/** The page as its address asks for it, with the acts on it: what Orchestrate and a space's Work both draw from. */
export function useWorkPage(page: OrchestratePage): { readonly oz: Oz; readonly touch: () => void; readonly toast: ReactNode } {
  const here = useHere();
  const today = todayHere();
  const { page: p, touch } = useWhole(useMemo(() => pageAt(page, here), [page, here]));
  const v = useMemo(() => inView(p, today), [p, today]);
  const n = useMemo(() => namesOf(p), [p]);
  const { busy, told, tell, run, hush } = useRuns();
  const at = useRef(p);
  at.current = p;
  const oz: Oz = useMemo(() => ({ p, v, n, today, busy, tell, run, go: (change, replace) => navigate(hrefOf(at.current, change), replace ? { replace } : undefined) }), [p, v, n, today, busy]);
  useLayoutEffect(() => picks.on(p.base), [p.base]);
  return { oz, touch, toast: <Toast told={told} hush={hush} run={run} /> };
}

export function MapView({ view }: { readonly view: ViewOf<'map'> }) {
  const { oz, touch, toast } = useWorkPage(view.page);
  const { tab } = oz.p;
  return (
    <OzContext.Provider value={oz}>
      {tab === 'work' ? (
        <div className="wl-page fills" onPointerMove={touch} onPointerDown={touch} onKeyDown={touch}>
          <div className="oz">
            <Top m={view} />
          </div>
          <WorkList start={<StartHere />} />
          {toast}
        </div>
      ) : (
        <div className="oz fills" onPointerMove={touch} onPointerDown={touch} onKeyDown={touch}>
          <Top m={view} />
          <div className="oz-body">{tab === 'plans' ? <PlansTab /> : <MapTab />}</div>
          {toast}
        </div>
      )}
    </OzContext.Provider>
  );
}

/** The one bar: the tabs, whose work, which programs, a search, and New plan. */
function Top({ m }: { readonly m: ViewOf<'map'> }) {
  const { p } = useOz();
  const phone = usePhone();
  const lane = p.lanes.find((l) => l.id === p.program);
  const mode = m.modes.find((x) => x.id === p.mode);
  const stay = p.tab === 'plans' && p.at ? { at: p.at } : {};
  return (
    <header className="top">
      <BarTitle title={m.title} space={m.space ?? undefined} />
      {phone ? <GuideButton /> : null}
      {p.yours ? null : (
        <nav className="otabs" aria-label="Orchestrate">
          {TABS.map((t) => (
            <a key={t} href={hrefOf(p, { tab: t, at: undefined, in: undefined })} {...(t === p.tab ? { className: 'on', 'aria-current': 'page' as const } : {})}>
              {TAB_WORD[t]}
            </a>
          ))}
        </nav>
      )}
      <span className="sp" />
      {p.yours ? null : (
        <>
          <Drop label={mode?.text ?? 'Mine'} className="btn g hide" title="Whose work this shows" right>
            {(close) => m.modes.map((x) => <Line key={x.id} text={x.text} on={x.id === p.mode} href={hrefOf({ ...p, mode: x.id }, stay)} onPick={close} />)}
          </Drop>
          <Drop label={lane?.name ?? 'All programs'} className="btn g hide" title="Which programs this shows" right>
            {(close) => (
              <div className="oz-list">
                <Line text="All programs" on={!p.program} href={hrefOf(p, { ...stay, program: undefined })} onPick={close} />
                {p.lanes.map((l) => (
                  <Line key={l.id} text={l.name} on={l.id === p.program} href={hrefOf(p, { ...stay, program: l.id })} onPick={close} />
                ))}
              </div>
            )}
          </Drop>
        </>
      )}
      <Search />
      {phone ? null : <GuideButton />}
      {p.newPlan && !p.yours ? <New /> : null}
    </header>
  );
}

const KEY = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

/** Words find work, a key finds one thing, and a question goes to the chief of staff. */
function Search() {
  const { n, go, run } = useOz();
  const [text, setText] = useState('');
  const show = (query: string): void => go({ tab: 'work', at: undefined, view: undefined, query });
  const find = (e: FormEvent): void => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    if (t.endsWith('?')) return dock.toChief(t);
    const up = t.toUpperCase();
    if (!KEY.test(t)) return show(`${t.replace(/[:"|]/g, ' ').replace(/\s+/g, ' ').trim()} state: open`);
    if (n.byKey.has(up)) return show(`key: ${up}`);
    // Not a key in view: the number its asker's own tracker gave it, or a thing the page holds no row of.
    void run('Looking it up', async () => {
      const found = await get<{ readonly rows: readonly unknown[] }>(`/api/v1/items?${new URLSearchParams({ query: `ref: ${up} limit: 1` })}`);
      show(`${found.rows.length ? 'ref' : 'key'}: ${up}`);
    });
  };
  return (
    <form className="search hide" role="search" onSubmit={find}>
      <input type="text" value={text} placeholder="Search or ask" aria-label="Search the work, or ask your chief of staff with a question mark" onChange={(e) => setText(e.target.value)} />
    </form>
  );
}

function New() {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), at);
  return (
    <span className="oz-new" ref={at}>
      <button type="button" className="btn" aria-label="New plan" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="plus" size={14} />
        <span className="act-w">New plan</span>
      </button>
      {open ? <NewPlan close={() => setOpen(false)} /> : null}
    </span>
  );
}
