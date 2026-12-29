/**
 * The organization's own pages in the guide, for its admins (VAN-5098):
 * how many of the agents and tools people have are explained, each page
 * that is owed, and the document the pages are in.
 */
import { useState } from 'react';
import type { AdminGuideModel, AdminGuideRow } from '../../../hub/src/web/admin-guide.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton } from '../kit/controls.tsx';
import { BarTitle } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { Mark } from './guide-org.tsx';

/** Sends a change, says what came of it, and draws the page again. */
function useSend(): { readonly busy: boolean; readonly press: (go: () => Promise<string>) => void } {
  const acts = useActs();
  const [busy, setBusy] = useState(false);
  const press = (go: () => Promise<string>): void => {
    setBusy(true);
    void go()
      .then(async (line) => {
        await acts.refresh();
        acts.say(line);
      })
      .catch((e: unknown) => acts.say(e instanceof Error ? e.message : 'That did not land.'))
      .finally(() => setBusy(false));
  };
  return { busy, press };
}

function Row({ row, space, write }: { readonly row: AdminGuideRow; readonly space: string; readonly write: boolean }) {
  const { busy, press } = useSend();
  const mark = (act: 'right' | 'away', says: string) => press(() => send('POST', '/api/v1/help/marks', { space, page: row.page, act }).then(() => says));
  return (
    <div className={row.none ? 'bad' : 'warn'}>
      <i aria-hidden="true" />
      <b>{row.href ? <a href={row.href}>{row.title}</a> : row.title}</b>
      <span>{row.says}</span>
      <p>
        {row.draft ? (
          <a href={row.draft}>Read the draft</a>
        ) : write && row.gone ? (
          <button type="button" disabled={busy} onClick={() => mark('away', 'Put away. The guide no longer shows it.')}>
            Put it away
          </button>
        ) : write ? (
          <>
            {row.none ? null : (
              <button type="button" disabled={busy} onClick={() => mark('right', 'Kept as right from today.')}>
                Still right
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => press(() => send<{ readonly line: string }>('POST', '/api/v1/help/drafts', { space, page: row.page }).then((r) => r.line))}>
              Write it
            </button>
          </>
        ) : null}
      </p>
    </div>
  );
}

/** The guides an admin may name as the organization's. */
function Pick({ m, label }: { readonly m: AdminGuideModel; readonly label: string }) {
  const { press } = useSend();
  const name = (guide: string): void => press(() => send('PUT', '/api/v1/help/organization', { guide }).then(() => 'Named. Its pages are in the guide now.'));
  return <MenuButton label={label} align="left" items={m.choices.map((c) => ({ label: `${c.name}, in ${c.space}`, value: c.address }))} onPick={name} />;
}

function Where({ m }: { readonly m: AdminGuideModel }) {
  const { busy, press } = useSend();
  const g = m.guide;
  if (!g) {
    return (
      <>
        <h2>Where they live</h2>
        <p>In a guide of your own: a document in a space, with a page for each agent and tool, and one for each thing people should know about how you work. Name it here, and everyone reads its pages inside Vantage&apos;s guide, each person only the ones about what they have.</p>
        {m.act ? m.choices.length ? <Pick m={m} label="Choose the guide" /> : <p>No space you can open has a guide yet. Ask Sprout to start one.</p> : null}
      </>
    );
  }
  return (
    <>
      <h2>Where they live</h2>
      <p>
        In the space {g.space.href ? <a href={g.space.href}>{g.space.name}</a> : g.space.name}. Its authors write them, and every change is kept.
      </p>
      {m.lost.length ? <p>{m.lost.length === 1 ? 'One note is' : `${m.lost.length} notes are`} on a page Vantage&apos;s guide no longer has: {m.lost.join(', ')}.</p> : null}
      {m.act ? (
        <div className="go-pick">
          {m.choices.length ? <Pick m={m} label="Use another guide" /> : null}
          <button type="button" className="btn sm" disabled={busy} onClick={() => press(() => send('PUT', '/api/v1/help/organization', { guide: null }).then(() => 'Taken out. The guide shows only Vantage’s own pages.'))}>
            Take them out of the guide
          </button>
        </div>
      ) : null}
    </>
  );
}

export function AdminGuide({ view: m }: { readonly view: ViewOf<'admin-guide'> }) {
  const c = m.counts;
  return (
    <div className="g-guide">
      <div className="g-art gp go go-keep">
        <header className="go-t-top">
          <Mark mark={m.mark} />
          <div>
            <p className="g-kick">Admin, Organization</p>
            <BarTitle title="Your own pages in the guide" />
          </div>
        </header>
        <div className="go-sum">
          <div>
            <b>{c.all}</b>agents and tools people have
          </div>
          <div className="ok">
            <b>{c.right}</b>have a page that is right
          </div>
          <div className="warn">
            <b>{c.maybe}</b>may be out of date
          </div>
          <div className="bad">
            <b>{c.none}</b>have no page
          </div>
        </div>
        {m.guide && m.rows.length ? (
          <div className="go-rows">
            {m.rows.map((r) => (
              <Row key={r.page} row={r} space={m.guide!.space.slug} write={m.write} />
            ))}
          </div>
        ) : null}
        <Where m={m} />
      </div>
    </div>
  );
}
