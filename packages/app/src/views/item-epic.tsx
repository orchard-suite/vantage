/**
 * An item made of smaller parts (VAN-3181), as item-epic.ts groups them. An
 * epic says what it is by its title, and its card is a stack that shows
 * where it fits in the plan (epic/route.tsx). Under the card its parts
 * stand by what can happen to each now: at work, next, ready to start, starting by itself later,
 * and the reader's own to do, each with the one press that moves it; the
 * ones set aside, shipped, and dropped fold. The hub answers all of it;
 * this draws the answer.
 */
import { Fragment, useState, type ReactNode } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { Split, SplitAct, SplitGroup, SplitLast, SplitRow } from '../../../hub/src/web/item-epic.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useStart } from './start-ask.tsx';
import { useChain } from './item-run.tsx';
import { Fold } from './item-fold.tsx';
import { AddPart, PartMenu, PartsRest } from './item-parts.tsx';
import { EpicZoom } from './epic/zoom.tsx';

/** What an epic is, over its title: the word, and how many parts it has. */
export function EpicMark({ n }: { readonly n: number }) {
  return (
    <span className="ep-id">
      <span className="ep-tag">
        <Icon name="stack" size={14} />
        Epic
      </span>
      <span className="ep-n">{`${n} ${n === 1 ? 'part' : 'parts'}`}</span>
    </span>
  );
}

/** What the whole of it still needs before it can finish, under the card's acts. */
export function EpicLast({ rows }: { readonly rows: readonly SplitLast[] }) {
  return (
    <div className="ep-last">
      <h3>Before the whole epic can finish</h3>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <i className={r.yours ? 'ep-ring yours' : 'ep-ring'} aria-hidden="true" />
            <span dangerouslySetInnerHTML={{ __html: r.html }} />
            {r.open ? (
              <a className="btn ghost sm" href={r.open.href}>
                {r.open.label}
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

type StartAct = Extract<SplitAct, { kind: 'start' }>;

/** Start on one part. That a builder is on another part, or that the line is full, is what the page already shows, so neither asks first. */
function StartOne({ k, act }: { readonly k: string; readonly act: StartAct }) {
  const w = useWrite();
  const go = useStart(k, () => void w.run('POST', `/api/v1/items/${encodeURIComponent(k)}/start`, {}), false, (a) => !!a.ask || a.warnings.some((x) => x.id !== 'parent'));
  return (
    <>
      <button type="button" className="btn sm" aria-expanded={go.open} disabled={go.busy || w.busy} onClick={() => void go.press()}>
        {go.open ? 'Cancel' : act.label}
        <span className="sr-only">{` ${k}`}</span>
      </button>
      <WriteError text={go.error ?? w.error} />
      {go.ask}
    </>
  );
}

/** Start on a part and the parts it waits for, each after the one before it. */
function StartChain({ k, act }: { readonly k: string; readonly act: StartAct }) {
  const go = useChain();
  return (
    <>
      <button type="button" className="btn sm" disabled={go.busy} title={`Starts ${act.goals.join(', then ')}`} onClick={() => void go.start(act.goals)}>
        {act.label}
        <span className="sr-only">{`, up to ${k}`}</span>
      </button>
      <WriteError text={go.error} />
    </>
  );
}

function Act({ r }: { readonly r: SplitRow }) {
  if (!r.act) return null;
  if (r.act.kind === 'open')
    return (
      <a className="btn sm" href={r.act.href}>
        {r.act.label}
        <span className="sr-only">{` ${r.key}`}</span>
      </a>
    );
  return r.act.goals.length > 1 ? <StartChain k={r.key} act={r.act} /> : <StartOne k={r.key} act={r.act} />;
}

function Row({ r, g, m }: { readonly r: SplitRow; readonly g: SplitGroup; readonly m: ItemModel }) {
  const over = g.at === 'shipped' || g.at === 'dropped';
  return (
    <li className={r.after || r.says ? 'said' : undefined}>
      <i className={`ep-ring ${g.at}`} aria-hidden="true" />
      <div className="ep-t">
        <a className="ep-ti" href={r.url}>
          {r.title}
        </a>
        <a className="oi-key" href={r.url} tabIndex={-1}>
          {r.key}
        </a>
        {r.chip ? <span className="ep-chip">{r.chip}</span> : null}
        {r.away ? <span className="oi-away">{r.away}</span> : null}
        {r.after || r.says ? (
          <span className="ep-w">
            {r.after ? 'after ' : null}
            {r.after?.map((a, i) => (
              <Fragment key={a.title}>
                {i ? (i === r.after!.length - 1 ? ' and ' : ', ') : null}
                {a.url ? <a href={a.url}>{a.title}</a> : a.title}
              </Fragment>
            ))}
            {r.after && r.says ? ', ' : null}
            {r.says}
          </span>
        ) : null}
      </div>
      {r.stands ? <span className={g.at === 'working' ? 'ep-r live' : over ? 'ep-r day' : 'ep-r'}>{r.stands}</span> : r.size ? <span className="ep-r">{r.size}</span> : null}
      <Act r={r} />
      <PartMenu x={r} parent={m.key} author={m.author} />
    </li>
  );
}

/** How many rows a group shows before the rest wait for a press: what is next needs no press, so it shows the first two. */
const FIRST: Readonly<Partial<Record<SplitGroup['at'], number>>> = { next: 2 };
const SHOWN = 12;

function Rows({ g, m }: { readonly g: SplitGroup; readonly m: ItemModel }) {
  const [all, setAll] = useState(false);
  const first = FIRST[g.at] ?? SHOWN;
  const shown = all || g.rows.length <= first + 1 ? g.rows : g.rows.slice(0, first);
  const rest = g.rows.length - shown.length;
  return (
    <>
      <ul className="ep-rows">
        {shown.map((r) => (
          <Row key={r.key} r={r} g={g} m={m} />
        ))}
      </ul>
      {rest ? (
        <button type="button" className="fo-b ep-more" onClick={() => setAll(true)}>
          <i className="fo-caret" aria-hidden="true" />
          {`${rest} more`}
        </button>
      ) : null}
    </>
  );
}

/** An open item's parts, grouped by what can happen to each now; over an epic's stand the steps out to the rest of the plan. */
export function EpicParts({ m, s }: { readonly m: ItemModel; readonly s: Split }) {
  const p = m.parts;
  const list = (
    <>
      {s.groups.map((g) => (
        <section key={g.at} className="ep-g" id={g.at} aria-labelledby={`${g.at}-h`}>
          <h3 id={`${g.at}-h`}>
            {g.title} <em>{g.n}</em>
            {g.sub ? <small>{g.sub}</small> : null}
          </h3>
          <Rows g={g} m={m} />
        </section>
      ))}
      {s.folds.length ? (
        <div className="ep-folds">
          {s.folds.map((g) => (
            <Fold key={g.at} id={`parts-${g.at}`} title={g.title} n={g.n} right={g.sub}>
              <Rows g={g} m={m} />
            </Fold>
          ))}
        </div>
      ) : null}
      {p ? <PartsRest p={p} /> : null}
      {p?.add && !m.locked ? <AddPart parent={m.key} placeholder={p.add} /> : null}
    </>
  );
  return <PartsFrame epic={s.epic} open={s.open} list={list} />;
}

/** The section the parts stand in, with how many are still open. */
export function PartsFrame({ epic, open, list }: { readonly epic: boolean; readonly open: number; readonly list: ReactNode }) {
  const heading = (
    <h2 id="parts-h" className="ep-h">
      {epic ? 'Parts of this epic' : 'Its parts'} <span>{open ? `${open} still open` : 'None still open'}</span>
    </h2>
  );
  return (
    <section className="ep-parts" id="parts" data-sprout-panel="Parts" aria-labelledby="parts-h">
      <EpicZoom heading={heading} list={list} />
    </section>
  );
}

/** Everything written of an epic, in one fold: its first line stands under the title. */
export function EpicAbout({ whose, lead, holds, children }: { /** Whose words they are, when someone else wrote them (VAN-5039). */ readonly whose?: ReactNode; readonly lead?: string | undefined; /** The places inside the fold a link may name. */ readonly holds: readonly string[]; readonly children: ReactNode }) {
  return (
    <div className="ep-about">
      <Fold id="epic-about" title="More on what it is for, and what done means" holds={holds}>
        {whose}
        {lead ? <div className="rec-body" dangerouslySetInnerHTML={{ __html: lead }} /> : null}
        {children}
      </Fold>
    </div>
  );
}
