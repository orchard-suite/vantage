/**
 * A running sprint's face: its console in the five groups (VAN-3211),
 * each row with the one act that moves it. Answer and Open run go to the
 * item's page; Start reads the start answer first and asks only when
 * something should be known (start-ask.tsx). Shipped work folds to one
 * line. The sheet asks before a Stop or a Swap: what stops, what is kept,
 * what starts, and where the sprint goes. A Stop pauses its work and keeps
 * it a running sprint with nobody on it; a Swap stops it and starts a
 * draft in its place.
 */
import { Fragment, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SprintRow } from '../../../hub/src/web/sprint-page.ts';
import type { StartAnswer } from '../../../hub/src/tracking/start.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { readStart, runFix, StartAsk } from './start-ask.tsx';
import { Group, GROUP_ORDER, ItemLine } from './work-groups.tsx';
import { AddWork } from './sprint-board.tsx';

type Plan = ViewOf<'plan'>;
export type SheetKind = 'stop' | 'swap';

const EMPTY = { you: 'Nothing waits on you.', building: 'Nobody is building here.', ready: 'Nothing waits to start.', waiting: 'Nothing waits on other work.', shipped: 'None shipped in this sprint yet.' } as const;

export function SprintConsole({ m }: { readonly m: Plan }) {
  const w = useWrite();
  const [asked, setAsked] = useState<StartAnswer | null>(null);
  const [shipped, setShipped] = useState(false);
  const ask = async (key: string): Promise<void> => {
    try {
      const a = await readStart(key);
      if (!a) return;
      if (!a.can) return w.fail(a.not ?? `${key} cannot start now.`);
      if (!a.warnings.length && !a.queue) return void (await runFix(w, a.go));
      setAsked(a);
    } catch (e) {
      w.fail(e instanceof Error ? e.message : 'The start could not be read.');
    }
  };
  const act = (r: SprintRow) =>
    r.act === 'answer' ? (
      <a className="btn sm primary" href={r.url}>Answer</a>
    ) : r.act === 'open' ? (
      <a className="btn sm" href={r.url}>{r.group === 'building' ? 'Open run' : 'Open'}</a>
    ) : r.act === 'start' ? (
      <button type="button" className="btn sm" disabled={w.busy} onClick={() => void ask(r.key)}>Start</button>
    ) : undefined;
  const tone = (r: SprintRow): string | undefined => (r.group === 'you' ? 'you' : r.group === 'waiting' ? 'wait' : undefined);
  const rows = m.sprint.rows;
  return (
    <div>
      {GROUP_ORDER.map((g) => {
        const of = rows.filter((r) => r.group === g);
        if (g === 'shipped') {
          return (
            <Group key={g} g={g} count={of.length || undefined} empty={EMPTY.shipped}>
              {of.length && !shipped ? (
                <div className="wkg-none">
                  {of.length} shipped in this sprint.{' '}
                  <button type="button" className="wkg-more" onClick={() => setShipped(true)}>Open the list</button>
                </div>
              ) : (
                of.map((r) => <ItemLine key={r.key} itemKey={r.key} title={r.title} url={r.url} size={r.tee} />)
              )}
            </Group>
          );
        }
        return (
          <Group key={g} g={g} count={of.length} empty={EMPTY[g]}>
            {of.map((r) => (
              <Fragment key={r.key}>
                <ItemLine itemKey={r.key} title={r.title} url={r.url} size={r.tee} act={act(r)} note={r.note ? <span className={tone(r)}>{r.note}</span> : undefined} />
                {asked?.item === r.key ? <StartAsk a={asked} close={() => setAsked(null)} /> : null}
              </Fragment>
            ))}
          </Group>
        );
      })}
      {m.fills ? <AddWork m={m} /> : null}
      <WriteError text={w.error} />
    </div>
  );
}

/** The sheet that asks before a Stop or a Swap of the sprint. */
export function SprintSheet({ m, kind, close }: { readonly m: Plan; readonly kind: SheetKind; readonly close: () => void }) {
  const w = useWrite();
  const s = m.sprint;
  const stop = s.stop;
  const [to, setTo] = useState(s.swaps[0]?.key ?? '');
  const swap = kind === 'swap';
  const other = s.swaps.find((x) => x.key === to);
  const building = stop?.building ?? [];
  const note = swap && other ? `Swapped for ${other.key} (${other.title}).` : 'Stopped from Orchestrate.';
  const go = (): void => {
    const done = (ok: boolean): void => void (ok && close());
    if (swap && other) {
      void w.run('POST', '/api/v1/items/batch', { actions: [
        { verb: 'abort', item: m.key, note, key: crypto.randomUUID() },
        { verb: 'move', item: other.key, to: 'running', key: crypto.randomUUID() },
      ] }).then(done);
    } else void w.run('POST', `/api/v1/items/${encodeURIComponent(m.key)}/abort`, { note }).then(done);
  };
  return (
    <div className="sz-sheet" role="dialog" aria-label={swap ? `Swap ${m.title}` : `Stop ${m.title}`}>
      <h3>{swap ? `Swap ${m.title} for…` : `Stop ${m.title}?`}</h3>
      {swap ? (
        <div className="opt" role="radiogroup">
          {s.swaps.map((x) => (
            <label key={x.key} className={x.key === to ? 'on' : undefined}>
              <input type="radio" name="swap-to" checked={x.key === to} onChange={() => setTo(x.key)} />
              {x.title}
            </label>
          ))}
        </div>
      ) : null}
      <div className="sec">
        <h4>What stops</h4>
        <span className="r" style={{ ['--c' as string]: 'var(--group-waiting)' }}>
          {building.length ? `${building.length === 1 ? '1 builder stops' : `${building.length} builders stop`}: ${building.join(', ')}` : 'No builder is at work on it.'}
        </span>
        {stop?.asks.length ? <span className="r">{stop.asks.length === 1 ? `Its open question, ${stop.asks[0]}, stays in your Inbox.` : `Its ${stop.asks.length} open questions stay in your Inbox.`}</span> : null}
      </div>
      <div className="sec">
        <h4>What is kept</h4>
        <span className="r">Its work so far is kept, and picks up where it left off.</span>
        <span className="r">{stop?.shipped ? `${stop.shipped} shipped ${stop.shipped === 1 ? 'item stays' : 'items stay'} shipped.` : 'Nothing in it has shipped yet, so nothing is undone.'}</span>
      </div>
      <div className="sec">
        <h4>What starts</h4>
        <span className="r" style={{ ['--c' as string]: 'var(--group-building)' }}>{swap && other ? `${other.title}: its free items start now, as builders free.` : 'Nothing starts by itself.'}</span>
      </div>
      <div className="sec">
        <h4>Where {m.title} goes</h4>
        <span className="r">Paused: it stays a running sprint with nobody on its {stop?.open ?? 0} open items. Start again brings it back.</span>
      </div>
      <div className="go">
        <button type="button" className={`btn ${swap ? 'primary' : 'danger'}`} disabled={w.busy || (swap && !other)} onClick={go}>
          {swap ? 'Swap' : 'Stop'}
        </button>
        <button type="button" className="btn ghost" onClick={close}>Cancel</button>
      </div>
      <WriteError text={w.error} />
    </div>
  );
}
