/**
 * Orchestrate's acts (VAN-3180, VAN-3211, VAN-0032), each through the
 * hub's own verbs: Start reads the start answer and asks first when it
 * warns; This first and Put after place an item in the lineup of the scope
 * that steers (VAN-3086); Add to a sprint puts it in a plan; Answer, Review,
 * and the rest open the item where its gate waits. Stop, Swap, and Shelf
 * open the move sheet in the tray's place, which says what each does
 * before it does it.
 */
import { WriteError } from '../kit/controls.tsx';
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { ScheduleMove } from '@vantage/layout';
import type { ZoomSprint } from '../../../hub/src/tracking/zoom-read.ts';
import type { MoveOption } from '../../../hub/src/tracking/gate.ts';
import { get, send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { useStart } from './start-ask.tsx';

const enc = encodeURIComponent;

/** What the move sheet is open on: stop, swap, or shelf a sprint, an epic, or an item. */
export interface SheetAsk {
  readonly kind: 'stop' | 'swap' | 'shelf';
  readonly on: 'sprint' | 'epic' | 'item';
  readonly key: string;
}

export const SheetContext = createContext<{ readonly ask: SheetAsk | null; readonly open: (a: SheetAsk | null) => void }>({ ask: null, open: () => undefined });
export const useSheet = () => useContext(SheetContext);

/** A press that opens the move sheet. */
export function SheetBtn({ ask, label, tone }: { readonly ask: SheetAsk; readonly label: string; readonly tone?: 'primary' | 'danger' }) {
  const { open } = useSheet();
  return (
    <button type="button" className={`btn${tone ? ` ${tone}` : ''}`} onClick={() => open(ask)}>
      {label}
    </button>
  );
}

/** Start: read the start answer, start at once when nothing warns, else ask with each warning's fix. */
export function StartBtn({ item, primary, label = 'Start' }: { readonly item: string; readonly primary?: boolean; readonly label?: string }) {
  const s = useStart(item);
  return (
    <span className="oz-act">
      <button type="button" className={`btn${primary ? ' primary' : ''}`} disabled={s.busy} onClick={() => void s.press()}>
        {label}
      </button>
      {s.ask}
      <WriteError text={s.error ?? null} />
    </span>
  );
}

const GATE_WORD: Readonly<Record<ScheduleMove['act'], string>> = { answer: 'Answer', review: 'Review', approve: 'Approve', rule: 'Rule', apply: 'Apply', start: 'Start', nudge: 'Open run' };

/** The reader's own move on an item: it opens the item, where the gate waits. */
export function GateBtn({ move, primary = true }: { readonly move: Pick<ScheduleMove, 'act' | 'url' | 'key'>; readonly primary?: boolean }) {
  return (
    <a className={`btn${primary ? ' primary' : ''}`} href={move.url ?? `#${move.key}`}>
      {GATE_WORD[move.act]}
    </a>
  );
}

/** Start a draft sprint: it runs, and its work starts in its order. */
export function StartSprintBtn({ sprint, primary }: { readonly sprint: string; readonly primary?: boolean }) {
  const w = useWrite();
  return (
    <span className="oz-act">
      <button type="button" className={`btn${primary ? ' primary' : ''}`} disabled={w.busy} onClick={() => void w.run('POST', `/api/v1/items/${enc(sprint)}/move`, { to: 'running' })}>
        Start sprint
      </button>
      <WriteError text={w.error ?? null} />
    </span>
  );
}

/** This first: the item takes the top of the lineup. */
export function FirstBtn({ item, scope }: { readonly item: string; readonly scope?: string | undefined }) {
  const w = useWrite();
  if (!scope) return null;
  return (
    <span className="oz-act">
      <button type="button" className="btn" disabled={w.busy} onClick={() => void w.run('POST', `/api/v1/steering/${enc(scope)}/lineup`, { item, place: 'first' })}>
        This first
      </button>
      <WriteError text={w.error ?? null} />
    </span>
  );
}

/** A press that turns into a pick from a short list, and writes on the pick. */
function Pick({ label, choices, write, empty, primary }: { readonly primary?: boolean; readonly label: string; readonly choices: readonly { readonly key: string; readonly name: string }[]; readonly write: (key: string) => readonly [string, string, unknown]; readonly empty: string }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className={`btn${primary ? ' primary' : ''}`} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  return (
    <span className="oz-pick">
      {choices.length ? (
        <select
          aria-label={label}
          disabled={w.busy}
          defaultValue=""
          onChange={(e) => {
            const [method, url, body] = write(e.target.value);
            void w.run(method, url, body).then((ok) => ok && setOpen(false));
          }}
        >
          <option value="" disabled>
            {label}…
          </option>
          {choices.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </select>
      ) : (
        <span>{empty}</span>
      )}
      <button type="button" className="more" onClick={() => setOpen(false)}>
        Cancel
      </button>
      <WriteError text={w.error ?? null} />
    </span>
  );
}

/** Put after: the item goes in the lineup right after the one picked. */
export function AfterPick({ item, scope, lineup }: { readonly item: string; readonly scope?: string | undefined; readonly lineup: readonly { readonly key: string; readonly name: string }[] }) {
  if (!scope) return null;
  return <Pick label="Put after" choices={lineup.filter((l) => l.key !== item)} write={(after) => ['POST', `/api/v1/steering/${enc(scope)}/lineup`, { item, place: { after } }]} empty="The lineup is empty. Press This first." />;
}

/** Add to a sprint: the item joins a running sprint or a draft. */
export function SprintPick({ item, sprints, primary }: { readonly item: string; readonly sprints: readonly ZoomSprint[]; readonly primary?: boolean }) {
  const open = sprints.filter((s) => s.state !== 'closed');
  return <Pick {...(primary ? { primary } : {})} label="Add to a sprint" choices={open.map((s) => ({ key: s.key, name: `${s.title}${s.state === 'draft' ? ' (draft)' : ''}` }))} write={(plan) => ['PUT', '/api/v1/items', { item, plan }]} empty="No sprint is open here." />;
}

/** A row of acts that wraps. */
export const Acts = ({ children }: { readonly children: ReactNode }) => <div className="oz-actrow">{children}</div>;

/** The moves open to the reader on one item now. */
export const movesOf = (key: string): Promise<{ readonly state: string; readonly moves: readonly MoveOption[] }> => get(`/api/v1/items/${enc(key)}/moves`);

/** Moves an item by the first open move that fits, with the note when it needs one. Answers the state it went to, in words. */
export async function moveBy(key: string, fits: (m: MoveOption) => boolean, note: string, what: string): Promise<string> {
  const m = (await movesOf(key)).moves.find(fits);
  if (!m) throw new Error(`${key} cannot be ${what} from where it stands now.`);
  await send('POST', `/api/v1/items/${enc(key)}/move`, { to: m.to, ...(m.needs.includes('note') ? { note } : {}) });
  return m.toText;
}

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Shelves an item: its shelf label says what brings it back (owner, a day,
 * or an item's key), then it moves to its kind's aside state. A run that
 * was just stopped lets go of the item a moment later, so the aside move is
 * looked for again a few times before it fails.
 */
export async function shelve(key: string, until: string, note: string): Promise<void> {
  for (let i = 0; ; i++) {
    const open = (await movesOf(key)).moves.find((m) => m.aside);
    if (open) {
      await send('PUT', '/api/v1/items', { item: key, labels: { shelf: until } });
      await send('POST', `/api/v1/items/${enc(key)}/move`, { to: open.to, ...(open.needs.includes('note') ? { note } : {}) });
      return;
    }
    if (i >= 5) throw new Error(`${key} cannot go on the shelf from where it stands now.`);
    await pause(1000);
  }
}

/** A few writes as one act: busy while they run, the hub's words when one fails, and the page read again after. */
export function useSteps(): { readonly run: (fn: () => Promise<void>) => Promise<boolean>; readonly busy: boolean; readonly error: string | null } {
  const { refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not land; try again.');
      await refresh();
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error };
}

/** One press that runs a few writes as one act. */
export function StepsBtn({ label, run, primary }: { readonly label: string; readonly run: () => Promise<void>; readonly primary?: boolean }) {
  const s = useSteps();
  return (
    <span className="oz-act">
      <button type="button" className={`btn${primary ? ' primary' : ''}`} disabled={s.busy} onClick={() => void s.run(run)}>
        {label}
      </button>
      <WriteError text={s.error ?? null} />
    </span>
  );
}
