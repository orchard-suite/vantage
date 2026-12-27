/**
 * A running sprint's face: its console in the five groups (VAN-3211),
 * each row with the one act that moves it. Answer and Open run go to the
 * item's page; Start reads the start answer first and asks only when
 * something should be known (start-ask.tsx). Shipped work folds to one
 * line.
 */
import { Fragment, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SprintRow } from '../../../hub/src/web/sprint-page.ts';
import type { StartAnswer } from '../../../hub/src/tracking/start.ts';
import { useStarted } from '../lib/started.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { readStart, runFix, StartAsk } from './start-ask.tsx';
import { Group, GROUP_ORDER, ItemLine } from './work-groups.tsx';
import { AddWork } from './sprint-board.tsx';

type Plan = ViewOf<'plan'>;

const EMPTY = { you: 'Nothing waits on you.', building: 'Nobody is building here.', ready: 'Nothing waits to start.', waiting: 'Nothing waits on other work.', shipped: 'None shipped in this sprint yet.' } as const;

export function SprintConsole({ m }: { readonly m: Plan }) {
  const w = useWrite();
  const started = useStarted();
  const [asked, setAsked] = useState<StartAnswer | null>(null);
  const [shipped, setShipped] = useState(false);
  const ask = async (key: string): Promise<void> => {
    try {
      const a = await readStart(key);
      if (!a) return;
      if (!a.can) return w.fail(a.not ?? `${key} cannot start now.`);
      if (!a.warnings.length && !a.queue) return void (await runFix(w, a.go, () => started(key)));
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
    ) : r.act === 'stop' ? (
      <button type="button" className="btn sm" disabled={w.busy} onClick={() => void w.run('POST', `/api/v1/items/${encodeURIComponent(r.key)}/abort`, { note: 'Stopped from its sprint, before its builder came.' })}>Stop</button>
    ) : undefined;
  const tone = (r: SprintRow): string | undefined => (r.group === 'you' ? 'you' : r.group === 'waiting' || r.starting?.step === 'failed' ? 'wait' : undefined);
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
                <ItemLine itemKey={r.key} title={r.title} url={r.url} size={r.tee} act={act(r)} note={r.note || r.carried ? <>{r.carried ? `${r.carried}${r.note ? ' · ' : ''}` : null}{r.note ? <span className={tone(r)}>{r.note}</span> : null}</> : undefined} />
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
