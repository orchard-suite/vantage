/** What every state of a plan's page shares (VAN-3180, VAN-3211): its moves, and the menu of what it takes besides its main acts. */
import type { ReactNode } from 'react';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import { send } from '../lib/api.ts';
import { Icon } from '../kit/icon.tsx';
import { count } from './orchestrate-model.ts';
import { Drop, item, Line, put, type Oz } from './orchestrate-kit.tsx';

/** The moves of a plan, by the state each goes to. */
export const moveTo = (key: string, to: string, note?: string): Promise<unknown> => send('POST', `${item(key)}/move`, { to, ...(note ? { note } : {}) });

/** Stops a running plan: its builders first, then the plan goes back to ready. */
export async function stopPlan(m: Pick<PlanPageModel, 'key'>): Promise<void> {
  await send('POST', `${item(m.key)}/abort`, { note: 'Stopped from Orchestrate.' });
  await moveTo(m.key, 'draft', 'Stopped from Orchestrate.');
}

/** A plan that closed or was put away goes back to ready to start. */
export const bringBack = (m: Pick<PlanPageModel, 'key' | 'title'>, run: Oz['run']): void =>
  void run('Bringing it back', async () => {
    await moveTo(m.key, 'draft');
    return { text: `${m.title} is back, ready to start.` };
  });

export interface PlanProps {
  readonly m: PlanPageModel;
  readonly run: Oz['run'];
  readonly busy: string | undefined;
  /** The most builders the house lets run at once. */
  readonly limit?: number | undefined;
  /** Opens a plan in place of this one, or the list of them. */
  readonly open: (key?: string) => void;
}

/** What a plan takes besides its main acts. */
export function More({ m, run, go = () => moveTo(m.key, 'running'), open, edit, total, first, className = 'btn g' }: Pick<PlanProps, 'm' | 'run' | 'open'> & { /** Starts it, with the work that comes along. */ readonly go?: () => Promise<unknown>; /** The lines only the page around it has. */ readonly first?: ReactNode; readonly className?: string; readonly edit: (what: 'name' | 'about') => void; readonly total: number }) {
  const may = (x: PlanPageModel['moves'][number]): boolean => m.moves.includes(x);
  const away = !m.locked && (may('away') || (m.state === 'running' && may('stop')));
  const { like } = m.sprint;
  return (
    <Drop label={<Icon name="more" size={16} />} className={className} title="More" chevron={false} right>
      {(close) => {
        const act = (fn: () => void) => (): void => {
          close();
          fn();
        };
        return (
          <>
            {first ? <div onClick={close}>{first}</div> : null}
            {!m.locked && (m.fills || m.moves.length) ? (
              <>
                <Line text="Rename" onPick={act(() => edit('name'))} />
                <Line text="Change its goal or dates" onPick={act(() => edit('about'))} />
              </>
            ) : null}
            {!m.locked && m.state === 'draft' && may('run')
              ? m.running.map((r) => (
                  <Line
                    key={r.key}
                    text={m.running.length === 1 ? 'Stop another plan and start this one' : `Stop ${r.title} and start this one`}
                    small={m.running.length === 1 ? r.title : undefined}
                    onPick={act(
                      () =>
                        void run(`Stopping ${r.title}`, async () => {
                          await stopPlan(r);
                          await go();
                          return `${r.title} stopped, and ${m.title} is running.`;
                        }),
                    )}
                  />
                ))
              : null}
            <Line
              text="Copy it"
              small="Its goal and where it was filled from, with nothing in it"
              onPick={act(
                () =>
                  void run('Copying it', async () => {
                    const { key } = await put({ kind: like.kind, title: like.title, labels: like.labels, owner: 'me' });
                    open(key);
                    return `${like.title} is ready to fill.`;
                  }),
              )}
            />
            <Line text="Its history and fields" href={m.edit} />
            {away ? (
              <>
                <hr />
                <Line
                  text="Put it away"
                  small={`${total ? `Its ${count(total, 'item')} stay${total === 1 ? 's' : ''} in it. ` : ''}Bring it back any time.`}
                  onPick={act(
                    () =>
                      void run('Putting it away', async () => {
                        if (m.state === 'running') await stopPlan(m);
                        await moveTo(m.key, 'aside');
                        return { text: `${m.title} is put away with its ${count(total, 'item')}.`, undo: async () => void (await moveTo(m.key, 'draft')) };
                      }),
                  )}
                />
              </>
            ) : null}
          </>
        );
      }}
    </Drop>
  );
}
