/**
 * How a program's guide covers its features (VAN-5098), on the space's
 * Guide tab: the counts, then the pages that may be out of date, the
 * chapters to look at, the features with no page, and the pages that are up
 * to date. A press has a page written, or says it is still right.
 */
import { useState } from 'react';
import type { GuideRow } from '../../../hub/src/web/guide-routes.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { SpaceTabs } from './room.tsx';
import { SpaceAbove, SpaceHeader } from './space-head.tsx';

type Act = 'draft' | 'right' | 'away' | 'keep';
const DONE: Readonly<Record<Exclude<Act, 'draft'>, string>> = { right: 'Kept as right from today.', away: 'Put away. The guide no longer shows it.', keep: 'Kept. The guide goes on showing it.' };

function Row({ row, space, may }: { readonly row: GuideRow; readonly space: string; readonly may: boolean }) {
  const acts = useActs();
  const [busy, setBusy] = useState<Act | null>(null);
  const press = (act: Act): void => {
    setBusy(act);
    const sent = act === 'draft' ? send<{ readonly line: string }>('POST', '/api/v1/help/drafts', { space, page: row.page }).then((r) => r.line) : send('POST', '/api/v1/help/marks', { space, page: row.page, act }).then(() => DONE[act]);
    void sent
      .then(async (line) => {
        await acts.refresh();
        acts.say(line);
      })
      .catch((e: unknown) => acts.say(e instanceof Error ? e.message : 'That did not land.'))
      .finally(() => setBusy(null));
  };
  const button = (act: Act, text: string, main = false) => (
    <button type="button" className={`btn sm${main ? ' primary' : ''}`} disabled={busy !== null} onClick={() => press(act)}>
      {text}
    </button>
  );
  const none = row.page.startsWith('feature:');
  return (
    <li className="g-l">
      <b>{row.href ? <a href={row.href}>{row.title}</a> : row.title}</b>
      <small>{row.place}</small>
      <span>{row.says}</span>
      {may ? (
        <span className="acts">
          {row.gone ? (
            <>
              {button('away', 'Put it away', true)}
              {button('keep', 'Keep it')}
            </>
          ) : (
            <>
              {row.draft ? (
                <a className="btn sm primary" href={row.draft.href} title={row.draft.key}>
                  See the draft
                </a>
              ) : (
                button('draft', 'Have it written', true)
              )}
              {none ? null : button('right', 'Still right')}
            </>
          )}
        </span>
      ) : null}
    </li>
  );
}

function List({ title, tone, rows, space, may }: { readonly title: string; readonly tone: 'warn' | 'bad'; readonly rows: readonly GuideRow[]; readonly space: string; readonly may: boolean }) {
  if (!rows.length) return null;
  return (
    <section>
      <h2>
        <i className={`g-dot ${tone}`} aria-hidden="true" />
        {title} <em>{rows.length}</em>
      </h2>
      <ul>
        {rows.map((r) => (
          <Row key={r.page} row={r} space={space} may={may} />
        ))}
      </ul>
    </section>
  );
}

export function GuideCoverView({ view: v }: { readonly view: ViewOf<'guide-cover'> }) {
  const c = v.cover;
  const s = { space: v.head.slug, may: c.may };
  const head = <SpaceHeader h={v.head} sub={[]} actions={<SpaceTabs m={v.tabs} head={v.head} />} />;
  if (c.unread) {
    return (
      <div className="room">
        <SpaceAbove h={v.head} />
        {head}
        <p className="g-cov">The catalog did not say which features this program has, so nothing here can be counted. Try again in a minute.</p>
      </div>
    );
  }
  return (
    <div className="room">
      <SpaceAbove h={v.head} />
      {head}
      <div className="g-cov">
        <dl className="g-sum">
          <div>
            <dd>{c.features}</dd>
            <dt>features people use</dt>
          </div>
          <div className="ok">
            <dd>{c.right}</dd>
            <dt>have a page that is up to date</dt>
          </div>
          <div className="warn">
            <dd>{c.maybe}</dd>
            <dt>have a page that may be out of date</dt>
          </div>
          <div className="bad">
            <dd>{c.none}</dd>
            <dt>have no page</dt>
          </div>
        </dl>
        <List title="May be out of date" tone="warn" rows={c.outOfDate} {...s} />
        <List title="Chapters to look at" tone="warn" rows={c.chapters} {...s} />
        <List title="No page" tone="bad" rows={c.noPage} {...s} />
        {c.upToDate.length ? (
          <details>
            <summary>
              <i className="g-dot ok" aria-hidden="true" />
              Up to date <em>{c.upToDate.length}</em>
            </summary>
            <ul>
              {c.upToDate.map((r) => (
                <li className="g-l" key={r.page}>
                  <b>{r.href ? <a href={r.href}>{r.title}</a> : r.title}</b>
                  <small>{r.place}</small>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </div>
  );
}
