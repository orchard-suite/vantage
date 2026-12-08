/**
 * The Desk's side panel (VAN-3135 point 8, VANR-396, VAN-5040): four
 * parts, one shown at a time. Shipped is the reader's work that shipped
 * lately, to look at, never to act on. Working now is the Floor. Delivered
 * is what their jobs made (desk-delivered.tsx). Timeline is what the
 * reader and their agents did, newest first, filtered by who, what, and
 * where; a job's run is one line there that opens its delivery. On a
 * phone the Desk's own bar reaches each part in one tap.
 */
import { useState } from 'react';
import { stateWord, type DeskModel, type EntryView, type ShippedView } from '../../../hub/src/web/desk-model.ts';
import { money, spendOf } from '../../../hub/src/floor/words.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { Icon, type IconName } from '../kit/icon.tsx';
import { Segmented } from '../kit/controls.tsx';
import { RAIL } from '../frame/rail.tsx';
import { Ago } from './desk-marks.tsx';
import { AskButton } from './desk-stage-ends.tsx';
import { FloorCard } from './floor-card.tsx';
import { CritPicture } from './crit-picture.tsx';
import { FeedbackOpener } from './feedback-form.tsx';
import { Delivered } from './desk-delivered.tsx';

export type SidePart = 'shipped' | 'working' | 'delivered' | 'timeline';
export const SIDE_PARTS: readonly { readonly part: SidePart; readonly label: string }[] = [
  { part: 'shipped', label: 'Shipped' },
  { part: 'working', label: 'Working now' },
  { part: 'delivered', label: 'Delivered' },
  { part: 'timeline', label: 'Timeline' },
];
export const SIDE_ID = 'desk-side';

/** The part to open first: the one the address names, else agents at work, else what jobs made that is new, else what shipped, else the timeline. */
export function firstPart(m: DeskModel): SidePart {
  if (m.side) return m.side.part;
  if (m.floor.working.length || m.floor.stopped.length) return 'working';
  if (m.delivered.some((d) => d.fresh)) return 'delivered';
  return m.shipped.length ? 'shipped' : 'timeline';
}

/** A button that posts once, then reads the page again; it says why when it fails. */
export function PostButton({ api, label, className }: { readonly api: string; readonly label: string; readonly className: string }) {
  const { refresh, say } = useActs();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        send('POST', api, {})
          .then(() => refresh())
          .catch((e: Error) => say(e.message || 'That did not work.'))
          .finally(() => setBusy(false));
      }}
    >
      {label}
    </button>
  );
}

function ShippedRow({ s }: { readonly s: ShippedView }) {
  return (
    <li className="dj-run">
      <span className="dj-top">
        <a className="link" href={s.href}>
          {s.title}
        </a>
        <Ago at={s.at} />
      </span>
      <span className="dj-by">{`${s.key} · ${s.state} · ${s.space.name}`}</span>
      {s.pictures.length ? (
        <span className="dj-pics">
          {s.pictures.map((p) => (
            <a key={p.src} href={p.src} target="_blank" rel="noreferrer">
              <img src={p.src} alt={p.name} loading="lazy" />
            </a>
          ))}
        </span>
      ) : null}
      {s.lines.length ? (
        <details className="dj-lines">
          <summary>{`Done when · ${s.lines.filter((l) => l.evidence).length} of ${s.lines.length} met`}</summary>
          <ol className="crit-list">
            {s.lines.map((l) => (
              <li key={l.n} className={`crit${l.evidence ? ' met' : ''}`}>
                <span className="crit-t">{l.text}</span>
                <span className="crit-ev">{l.evidence ?? 'open'}</span>
                {l.picture ? <CritPicture src={l.picture.src} name={l.picture.name} /> : null}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {s.live ? (
        <a className="link" href={s.live} target="_blank" rel="noreferrer">
          Open the live thing
        </a>
      ) : null}
      <FeedbackOpener itemKey={s.key} />
    </li>
  );
}

function Shipped({ list }: { readonly list: readonly ShippedView[] }) {
  if (!list.length) return <p className="df-none">Nothing of yours shipped in the last two weeks.</p>;
  return (
    <ul className="dj-list">
      {list.map((s) => (
        <ShippedRow key={s.key} s={s} />
      ))}
    </ul>
  );
}

function Working({ m }: { readonly m: DeskModel }) {
  const f = m.floor;
  const spend = spendOf([...f.working, ...f.stopped])
    .map((x) => money(x.amount, x.currency))
    .join(', ');
  return (
    <>
      <p className="df-sum">
        <span>{f.working.length ? `${f.working.length} at work` : 'Nobody at work'}</span>
        {spend ? <span className="df-spend">{spend}</span> : null}
        <a className="link" href={RAIL.floor}>
          All runs
        </a>
      </p>
      {f.working.length ? (
        <div className="fcards">
          {f.working.map((r) => (
            <FloorCard key={r.id} r={r} reader={m.reader} />
          ))}
        </div>
      ) : null}
      {f.stopped.length ? (
        <>
          <h3 className="df-sub">Stopped before it finished</h3>
          <div className="fcards">
            {f.stopped.map((r) => (
              <FloorCard key={r.id} r={r} reader={m.reader} />
            ))}
          </div>
        </>
      ) : null}
      {!f.working.length && !f.stopped.length ? <p className="df-none">No agents are working. Open an item and hand it to an agent.</p> : null}
    </>
  );
}

const KIND_WORD: Readonly<Record<EntryView['kind'], string>> = { move: 'Moves', change: 'Changes', run: 'Runs', job: 'Jobs' };

function EntryRow({ e }: { readonly e: EntryView }) {
  const api = e.act ? `/api/v1/desk/acts/${encodeURIComponent(e.act.id)}` : '';
  const s = e.run ? stateWord(e.run.state) : null;
  return (
    <li className={`dj-act${e.fresh ? ' fresh' : ''}`}>
      <span className="dj-top">
        {e.href ? (
          <a className="link" href={e.href}>
            {e.text}
          </a>
        ) : (
          <span>{e.text}</span>
        )}
        {s ? <span className={`pill${s.tone ? ` ${s.tone}` : ''}`}>{s.word}</span> : null}
        <Ago at={e.at} />
      </span>
      <span className="dj-by">{[e.who.label, e.space?.name].filter(Boolean).join(' · ')}</span>
      {e.ask || e.act ? (
        <span className="dj-acts">
          {e.ask ? <AskButton about={{ run: e.ask }} small /> : null}
          {e.act?.undo ? <PostButton api={`${api}/undo`} label="Undo" className="btn sm" /> : null}
          {e.act ? <PostButton api={`${api}/dismiss`} label="Dismiss" className="btn sm ghost" /> : null}
        </span>
      ) : null}
    </li>
  );
}

/** The distinct values of one facet of the entries, in the order they first appear. */
function facet(list: readonly EntryView[], key: (e: EntryView) => readonly [string, string] | null): readonly (readonly [string, string])[] {
  const seen = new Map<string, string>();
  for (const e of list) {
    const k = key(e);
    if (k && !seen.has(k[0])) seen.set(k[0], k[1]);
  }
  return [...seen];
}

function Pick({ label, value, all, options, onPick }: { readonly label: string; readonly value: string; readonly all: string; readonly options: readonly (readonly [string, string])[]; readonly onPick: (v: string) => void }) {
  return (
    <select className="field" aria-label={label} value={value} onChange={(e) => onPick(e.currentTarget.value)}>
      <option value="">{all}</option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

/** What the reader and their agents did, newest first, filtered on the page by who, what, and where. */
export function Timeline({ list }: { readonly list: readonly EntryView[] }) {
  const [who, setWho] = useState('');
  const [kind, setKind] = useState('');
  const [space, setSpace] = useState('');
  const shown = list.filter((e) => (!who || e.who.id === who) && (!kind || e.kind === kind) && (!space || e.space?.slug === space));
  const fresh = list.some((e) => e.fresh);
  return (
    <>
      <div className="dj-filters">
        <Pick label="Who did it" value={who} all="Anyone" options={facet(list, (e) => [e.who.id, e.who.label])} onPick={setWho} />
        <Pick label="What kind" value={kind} all="Everything" options={facet(list, (e) => [e.kind, KIND_WORD[e.kind]])} onPick={setKind} />
        <Pick label="Which space" value={space} all="Every space" options={facet(list, (e) => (e.space ? [e.space.slug, e.space.name] : null))} onPick={setSpace} />
      </div>
      {fresh ? <PostButton api="/api/v1/desk/look" label="Mark seen" className="btn sm ghost dj-seen" /> : null}
      {shown.length ? (
        <ul className="dj-list">
          {shown.map((e) => (
            <EntryRow key={e.id} e={e} />
          ))}
        </ul>
      ) : (
        <p className="df-none">{list.length ? 'Nothing matches these filters.' : 'Nothing in the last two weeks.'}</p>
      )}
    </>
  );
}

/** The panel: one part at a time, picked by the reader. */
export function DeskSide({ m, part, onPart }: { readonly m: DeskModel; readonly part: SidePart; readonly onPart: (p: SidePart) => void }) {
  const fresh = m.delivered.filter((d) => d.fresh).length;
  const counts: Readonly<Record<SidePart, number | undefined>> = { shipped: m.shipped.length, working: m.floor.working.length, delivered: fresh || undefined, timeline: undefined };
  return (
    <aside className="df" id={SIDE_ID} aria-label="What shipped, who is working, what your jobs made, and what happened">
      <Segmented label="Show" className="df-parts" options={SIDE_PARTS.map((s) => ({ label: s.label, value: s.part, pressed: s.part === part, ...(counts[s.part] !== undefined ? { count: counts[s.part]! } : {}) }))} onPick={(v) => onPart(SIDE_PARTS.find((s) => s.part === v)?.part ?? part)} />
      {part === 'shipped' ? <Shipped list={m.shipped} /> : part === 'working' ? <Working m={m} /> : part === 'delivered' ? <Delivered list={m.delivered} open={m.side?.run} /> : <Timeline list={m.timeline} />}
    </aside>
  );
}

const JUMP_ICON = { shipped: 'check', working: 'floor', delivered: 'inbox', timeline: 'clock' } as const satisfies Readonly<Record<SidePart, IconName>>;

/** The phone's bar: each part of the panel in one tap, opened and scrolled to. */
export function SideJump({ part, onPart }: { readonly part: SidePart; readonly onPart: (p: SidePart) => void }) {
  return (
    <nav className="df-jump" aria-label="Jump to">
      {SIDE_PARTS.map((s) => (
        <button
          key={s.part}
          type="button"
          className="btn sm ghost"
          aria-pressed={s.part === part}
          onClick={() => {
            onPart(s.part);
            requestAnimationFrame(() => document.getElementById(SIDE_ID)?.scrollIntoView({ block: 'start' }));
          }}
        >
          <Icon name={JUMP_ICON[s.part]} size={14} />
          {s.label}
        </button>
      ))}
    </nav>
  );
}
