/**
 * The card of a set (VAN-3155): requests an agent read as one need. It says
 * the need once and the one piece of work for all of them, then each
 * request with the agent's pick, which the reader may change, and the note
 * its asker reads. A request unticked is out of the set: it is not sent,
 * and keeps its own card. One press sends every ticked pick, each to its own
 * request; one the hub refuses stays here with why. On a desktop, a sends.
 */
import { named } from '../lib/people.ts';
import { useEffect, useRef, useState } from 'react';
import type { NeedValues, SetItem, SetView } from '../../../hub/src/web/desk-stage-model.ts';
import { lacks, ownNeeds, pickedOf, sendSet, takesWork, type SetPick, type SetSent, type SetWork } from '../../../hub/src/web/desk-set-model.ts';
import { NEW_WORK } from '../../../hub/src/tracking/request-set-shape.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { typing } from '../lib/keys.ts';
import { useSeen } from '../lib/seen.ts';
import { AskerLine, DeskGlyph } from './desk-marks.tsx';
import { NeedFields, suggestedValues, WorkField } from './desk-stage-needs.tsx';
import type { Said } from './desk-stage.tsx';
import { SnoozeMenu, snoozedUntil } from './snooze-menu.tsx';

/** What the reader made of one request here. */
interface Mark {
  readonly on: boolean;
  /** The label of the move picked; none while the reader still picks one. */
  readonly pick: string;
  readonly note: string;
  readonly vals: NeedValues;
}

const noteOf = (i: SetItem, label: string): string => i.acts.find((a) => a.label === label)?.needs?.suggestion?.note ?? '';

/** A request as the agent left it: its pick, its note, and the values it filled; out of the press where it picked nothing. */
function markOf(i: SetItem): Mark {
  const pick = pickedOf(i)?.label ?? '';
  return { on: pick !== '', pick, note: noteOf(i, pick), vals: suggestedValues(i.acts.map(ownNeeds)) };
}

const requests = (n: number): string => `${n} request${n === 1 ? '' : 's'}`;

/** The one piece of work for the set: what the agent named, and the fields that change it. */
function SetWorkLine({ s, work, set }: { readonly s: SetView; readonly work: SetWork; readonly set: (w: SetWork) => void }) {
  const [open, setOpen] = useState(!s.work);
  const fresh = work.value.startsWith(NEW_WORK);
  const kind = s.kinds.find((k) => work.value === `${NEW_WORK}${k.value}`)?.name;
  if (!open)
    return (
      <div className="sg-set-work">
        <span className="sg-nl">{fresh ? 'Becomes one new item' : 'Becomes part of'}</span>
        <span className="sg-set-wt">
          {fresh ? null : <KeyChip k={work.value} {...(s.work?.href ? { href: s.work.href } : {})} />} {work.title}
          {fresh && kind ? <em>{kind}</em> : null}
        </span>
        <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>
          Change
        </button>
      </div>
    );
  return (
    <fieldset className="sg-needs">
      <legend>The one piece of work for all of them</legend>
      <div className="sg-need">
        <WorkField i={{ need: 'work', kind: 'work', title: 'The work they become', kinds: s.kinds }} value={work.value} set={(value) => set({ ...work, value })} />
      </div>
      {fresh ? (
        <label className="sg-need">
          <span className="sg-nl">Its title</span>
          <input className="field" type="text" value={work.title} maxLength={200} onChange={(e) => set({ ...work, title: e.target.value })} />
        </label>
      ) : null}
    </fieldset>
  );
}

/** One request of the set: whether it goes, its pick, what the pick needs, and the note its asker reads. */
function SetRow({ i, m, set, was, why, busy, onOpen }: { readonly i: SetItem; readonly m: Mark; readonly set: (m: Mark) => void; readonly was: string | undefined; readonly why: string | undefined; readonly busy: boolean; readonly onOpen: () => void }) {
  const act = i.acts.find((a) => a.label === m.pick);
  const unsure = pickedOf(i)?.needs?.suggestion?.unsure;
  // The agent's note argues for its own pick, so another pick starts with none; words the reader wrote stay.
  const choose = (pick: string): void => set({ ...m, on: pick !== '', pick, note: m.note === noteOf(i, m.pick) ? noteOf(i, pick) : m.note });
  return (
    <li data-out={m.on || was ? undefined : ''}>
      {was ? <Icon name="check" size={16} /> : <input type="checkbox" checked={m.on} disabled={busy || !act} aria-label={`Send ${i.key} with the set`} onChange={(e) => set({ ...m, on: e.currentTarget.checked })} />}
      <span>
        <span className="tt">{i.title}</span>
        <span className="mm">
          <KeyChip k={i.key} href={i.href} /> {i.asker ? `asked by ${named(i.asker)}` : null}
        </span>
      </span>
      {was ? (
        <span className="sg-was" role="status">
          {was}
        </span>
      ) : (
        <select className="field" value={m.pick} disabled={busy} aria-label={`The pick for ${i.key}`} onChange={(e) => choose(e.target.value)}>
          {pickedOf(i) ? null : <option value="">Choose</option>}
          {i.acts.map((a) => (
            <option key={a.label} value={a.label}>
              {a.label}
            </option>
          ))}
        </select>
      )}
      {was ? null : m.on && act ? (
        <div className="sg-set-more">
          <label className="sg-note">
            <span className="sg-nl">{`${i.asker ? `What ${named(i.asker)} reads` : 'A note'}${act.needsNote ? ' (needed)' : ''}`}</span>
            <textarea className="field" rows={2} maxLength={4000} value={m.note} disabled={busy} onChange={(e) => set({ ...m, note: e.target.value })} />
          </label>
          <NeedFields acts={[ownNeeds(act)]} vals={m.vals} set={(need, v) => set({ ...m, vals: { ...m.vals, [need]: v } })} />
          {unsure ? <p className="sg-sug">It could not tell: {unsure}</p> : null}
        </div>
      ) : (
        <p className="sg-set-more sg-set-out">
          Not sent with the others.{' '}
          <button type="button" className="link" onClick={onOpen}>
            Decide it on its own
          </button>
        </p>
      )}
      {why ? <p className="sg-set-more sg-set-why">{why}</p> : null}
    </li>
  );
}

export function SetCard({ s, at, to, of, snooze, onDone, onEach, onOpen }: { readonly s: SetView; readonly at: number; readonly to: number; readonly of: number; readonly snooze: readonly string[]; readonly onDone: (said: Said) => void; readonly onEach: (row: string) => void; readonly onOpen: (row: string) => void }) {
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(() => new Map());
  const [work, setWork] = useState<SetWork>({ value: s.work?.value ?? '', title: s.work?.title ?? '' });
  // What was sent of each request here, by its key, and why one was refused.
  const [said, setSaid] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [refused, setRefused] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seen = useSeen();
  const { refresh } = useActs();
  const sent = useRef<SetSent>({ linked: new Set() });
  const mark = (i: SetItem): Mark => marks.get(i.key) ?? markOf(i);
  const left = s.items.filter((i) => !said.has(i.key));
  const picks = left.flatMap((i): SetPick[] => {
    const m = mark(i);
    const act = i.acts.find((a) => a.label === m.pick);
    return m.on && act ? [{ item: i, act, note: m.note, vals: m.vals }] : [];
  });
  const waiting = picks.flatMap((p) => {
    const l = lacks(p, work);
    return l ? [`${p.item.key} ${l} first.`] : [];
  });
  const can = !busy && picks.length > 0 && !waiting.length;
  const word = picks.length === left.length ? (left.length === 1 ? 'Send it' : `Send all ${left.length}`) : `Send ${picks.length} of ${left.length}`;

  const press = async (): Promise<void> => {
    if (!can) return;
    setBusy(true);
    setErr(null);
    const landed = new Map(said);
    // A request that moved on since the card was read is refused, and the card is read again.
    let behind = false;
    const no = await sendSet(
      picks,
      { need: s.need, work },
      sent.current,
      (actions) => send<{ readonly results: readonly { readonly status: string; readonly key?: string; readonly line: string; readonly moved?: string }[] }>('POST', '/api/v1/items/batch', { actions }, seen).then((b) => {
          behind ||= b.results.some((x) => x.moved);
          return b.results.map((x) => (x.moved ? { ...x, line: x.moved } : x));
        }),
      (p) => {
        landed.set(p.item.key, p.act.outcome?.after ?? `${p.act.label}: sent.`);
        setSaid(new Map(landed));
      },
    );
    setRefused(no);
    setBusy(false);
    const went = picks.filter((p) => !no.has(p.item.key));
    if (!no.size) return onDone({ text: `Sent ${requests(went.length)}, each with its own answer.`, kept: left.filter((i) => !went.some((p) => p.item === i)).map((i) => i.row) });
    for (const p of went) onEach(p.item.row);
    setErr(`${no.size} of ${picks.length} did not go. Why is beside each one.`);
    if (behind) void refresh().catch(() => undefined);
  };

  const ref = useRef(press);
  ref.current = press;
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'a' || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      void ref.current();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  return (
    <article className="stage" aria-label={`One need, ${requests(s.items.length)}`}>
      <header className="sg-head">
        <span className="sg-tag t-vio">
          <DeskGlyph g="waiting" tone="vio" size={13} />
          <span>{`One need, ${requests(s.items.length)}`}</span>
        </span>
        {snooze.length && left.length ? <SnoozeMenu items={left.map((i) => i.key)} choices={snooze} onDone={(until) => onDone({ text: snoozedUntil(until) })} /> : null}
        <span className="sg-of">{to > at ? `${at} to ${to} of ${of}` : `${at} of ${of}`}</span>
      </header>
      <h2 className="sg-ask">{s.items.length === 1 ? 'Send this answer?' : `Send these ${s.items.length} answers?`}</h2>
      <p className="sg-by">
        <AskerLine a={s.who} />
        <span>read these as one need, and picked an answer for each.</span>
      </p>
      <p className="sg-lead">{s.need}</p>
      {picks.some((p) => takesWork(p.act)) ? <SetWorkLine s={s} work={work} set={setWork} /> : null}
      <ul className="sg-st sg-set">
        {s.items.map((i) => (
          <SetRow key={i.key} i={i} m={mark(i)} set={(m) => setMarks((o) => new Map(o).set(i.key, m))} was={said.get(i.key)} why={refused.get(i.key)} busy={busy} onOpen={() => onOpen(i.row)} />
        ))}
      </ul>
      {waiting.length ? (
        <ul className="sg-wait">
          {waiting.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      {left.length ? (
        <div className="sg-verdicts" role="group" aria-label="Your answer for all of them">
          <button type="button" className="sg-v primary" disabled={!can} onClick={() => void press()}>
            <span className="sg-vl">
              {word}
              <kbd>A</kbd>
            </span>
            <span className="sg-vr">Each asker gets their own answer</span>
          </button>
        </div>
      ) : null}
      <WriteError text={err} />
      <div className="sg-foot">
        <span className="sg-keys">J / K to move</span>
      </div>
    </article>
  );
}
