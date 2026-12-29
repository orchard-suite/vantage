/**
 * A new plan from an epic (VAN-3180): one program's epics by what can
 * start now and what needs another epic first, in the order they start in.
 * One that needs others says which, and plans all of it in order or only
 * its own parts. Nothing here starts any work.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import { inWaitOrder, stillNeeds } from '../../../hub/src/tracking/start-order.ts';
import { count, namesOf } from './orchestrate-model.ts';
import { Drop, Line } from './orchestrate-kit.tsx';
import { pickedOf } from './orchestrate-picks.ts';
import { behindWords, epicsIn, mayStart, needWords, onePlace, type EpicAt } from './orchestrate-starts.ts';
import { NeedSheet } from './need-sheet.tsx';

/** What an epic with nothing to start and nothing to need stands on. */
const stands = (e: EpicAt): string => `${count(e.parts, 'part')}, ${e.left ? 'none free yet' : e.parts === 1 ? 'started' : 'all started'}`;

/** The one picked stays in view when what it needs opens under the list. */
const seen = (b: HTMLButtonElement | null): void => void requestAnimationFrame(() => b?.scrollIntoView({ block: 'nearest' }));

function Row({ e, small, on, act, pick }: { readonly e: EpicAt; readonly small: string; readonly on?: boolean; readonly act?: string; readonly pick: () => void }) {
  const text = (
    <span className="t">
      {e.at.title}
      <small>
        <span className="k">{e.epic}</span> {small}
      </small>
    </span>
  );
  return act ? (
    <div className="ep">
      {text}
      <button type="button" className="btn p s" aria-label={`${act}: ${e.at.title}`} onClick={pick}>
        {act}
      </button>
    </div>
  ) : (
    <button type="button" ref={on ? seen : undefined} className={`ep${on ? ' on' : ''}`} aria-expanded={on ?? false} onClick={pick}>
      {text}
    </button>
  );
}

function Group({ name, list, children }: { readonly name: string; readonly list: readonly EpicAt[]; readonly children: (e: EpicAt) => ReactNode }) {
  if (!list.length) return null;
  return (
    <section aria-label={name}>
      <h4>
        {name} <i>{list.length}</i>
      </h4>
      {list.map(children)}
    </section>
  );
}

export function NewFromEpic({ w, back, plan }: { /** Orchestrate with all its work; none while it is read. */ readonly w: OrchestratePage | undefined; readonly back: () => void; readonly plan: (e: EpicAt, keys: readonly string[]) => void }) {
  const lanes = useMemo(() => (w ? w.lanes.filter((l) => epicsIn(w, l.id).length) : []), [w]);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const [find, setFind] = useState('');
  const [at, setAt] = useState<string | undefined>(undefined);
  const lane = picked ?? (w ? onePlace(w) : undefined) ?? lanes[0]?.id;
  const order = useMemo(() => (w ? epicsIn(w, lane) : []), [w, lane]);
  const words = find.trim().toLowerCase();
  const fits = (e: EpicAt): boolean => !words || e.at.title.toLowerCase().includes(words) || e.epic.toLowerCase().includes(words);
  const first = w ? mayStart(w, lane).filter(fits) : [];
  const clean = new Set(first.map((e) => e.epic));
  const needy = order.filter((e) => !clean.has(e.epic) && e.needs.length > 0 && fits(e));
  const rest = order.filter((e) => !clean.has(e.epic) && !e.needs.length && fits(e));
  /** An epic's work and all it waits on, the part that waits on nothing first. */
  const wholeOf = (e: EpicAt): readonly string[] => inWaitOrder(w!.work!.rows, pickedOf(w!, namesOf(w!), new Set([e.epic])).go);
  const open = at ? needy.find((e) => e.epic === at) : undefined;
  return (
    <section className="np from" role="dialog" aria-label="New plan from an epic" onKeyDown={(k) => (k.key === 'Escape' && open ? (k.stopPropagation(), setAt(undefined)) : undefined)}>
      <div className="r">
        <b>New plan</b>
        <span className="m">From an epic</span>
        <button type="button" className="btn g s" onClick={back}>
          Back
        </button>
      </div>
      {w ? (
        <>
          <div className="r">
            {lanes.length > 1 ? (
              <Drop label={lanes.find((l) => l.id === lane)?.name ?? 'Program'} className="btn s">
                {(close) => (
                  <div className="oz-list">
                    {lanes.map((l) => (
                      <Line
                        key={l.id}
                        text={l.name}
                        n={epicsIn(w, l.id).length}
                        on={l.id === lane}
                        onPick={() => {
                          setPicked(l.id);
                          setAt(undefined);
                          close();
                        }}
                      />
                    ))}
                  </div>
                )}
              </Drop>
            ) : null}
            <input className="oz-find" type="text" value={find} placeholder="Find an epic" aria-label="Find an epic" onChange={(e) => setFind(e.target.value)} />
            <span className="m n">{count(order.length, 'epic')}</span>
          </div>
          <div className="eps">
            <Group name="Can start now" list={first}>
              {(e) => <Row key={e.epic} e={e} small={[count(e.parts, 'part'), behindWords(e)].filter(Boolean).join(', ')} act="Plan it" pick={() => plan(e, wholeOf(e))} />}
            </Group>
            <Group name="Needs another epic first" list={needy}>
              {(e) => <Row key={e.epic} e={e} small={needWords(stillNeeds(w.work!.starts!, e))} on={e.epic === at} pick={() => setAt(e.epic === at ? undefined : e.epic)} />}
            </Group>
            <Group name="Nothing to start yet" list={rest}>
              {(e) => <Row key={e.epic} e={e} small={stands(e)} act="Plan it" pick={() => plan(e, wholeOf(e))} />}
            </Group>
            {first.length + needy.length + rest.length ? null : <p className="none">{order.length ? 'No open epic has that name.' : 'No epic has open work.'}</p>}
          </div>
          {open ? <Needy key={open.epic} e={open} w={w} whole={wholeOf(open)} plan={plan} /> : null}
        </>
      ) : (
        <p className="none">Reading the epics…</p>
      )}
    </section>
  );
}

/** What an epic needs first, and the plan of all of it or of its own parts. */
function Needy({ e, w, whole, plan }: { readonly e: EpicAt; readonly w: OrchestratePage; readonly whole: readonly string[]; readonly plan: (e: EpicAt, keys: readonly string[]) => void }) {
  const need = stillNeeds(w.work!.starts!, e);
  const by = new Map(w.work!.rows.map((r) => [r.key, r]));
  const epics = new Map(w.work!.epics.map((x) => [x.key, x]));
  const own = whole.filter((k) => by.get(k)?.epic === e.epic);
  const shown = (x: { readonly title: string; readonly href: string } | undefined): { title?: string; href?: string } => (x ? { title: x.title, href: x.href } : {});
  return (
    <NeedSheet
      need={{ parts: need.parts, epics: need.epics.map((x) => ({ key: x.key, n: x.keys.length, of: x.of, ...shown(epics.get(x.key)) })), loose: need.loose.flatMap((k) => (k ? [{ key: k, ...shown(by.get(k)) }] : [])), ...(need.begins ? { begins: need.begins } : {}) }}
      own={own.length}
      free={e.free}
      all={{ label: `Plan all ${whole.length}, in order`, go: () => plan(e, whole) }}
      only={{ go: () => plan(e, own) }}
      busy={false}
    />
  );
}
