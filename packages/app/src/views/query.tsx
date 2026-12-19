/**
 * A saved query's page (VAN-3042), drawn as the Work list (VAN-5073), as
 * query-page.ts lays it out: its name, whose it is, how many it holds, and
 * where it is shared, with the looks List, Board, Timeline, and Flow
 * (VAN-3068) at the right; the views row with the sentence of how it
 * splits; its text as the bar's chips, which its owner changes and saves;
 * the facets beside Group, Sort, and Display; then the rows in the look the
 * display names, beside the peek. Under the list, the address agents read
 * it at.
 */
import { useCallback, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Alert } from '../kit/alert.tsx';
import { MenuButton } from '../kit/controls.tsx';
import { ControlLine, PageHeader } from '../kit/marks.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { Facets, FilterBarView, ViewsStrip } from './work-bars.tsx';
import { ListTools, useRememberView } from './list/display.tsx';
import { ListEngine } from './list/engine.tsx';
import { Tally } from './work.tsx';

type Page = ViewOf<'query'>;

/** Writes the bar's query as the saved query's own, kept where it is shared, then opens it as saved. */
function SaveChanges({ m, s }: { readonly m: Page; readonly s: NonNullable<Page['save']> }) {
  const [said, setSaid] = useState('');
  const save = (): void => {
    send('PUT', `/api/v1/queries/${encodeURIComponent(m.slug)}`, s)
      .then(() => navigate(`/queries/${encodeURIComponent(m.slug)}${m.list ? `?view=${m.list.display.view}` : ''}`))
      .catch((err: unknown) => setSaid(err instanceof Error ? err.message : 'It was not saved.'));
  };
  return (
    <>
      <button type="button" className="btn ghost sm wq-save" onClick={save}>
        Save changes
      </button>
      {said ? (
        <span className="wq-say" role="status">
          {said}
        </span>
      ) : null}
    </>
  );
}

export function QueryView({ view: m }: { readonly view: Page }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState<string | null>(null);
  const pick = useCallback((key: string, on: boolean) => setPicked((s) => (on ? new Set([...s, key]) : new Set([...s].filter((k) => k !== key)))), []);
  const clear = useCallback(() => setPicked(new Set()), []);
  useRememberView(m.pop, m.remember);
  const count = m.list ? `${m.list.source.total.toLocaleString('en-US')} ${m.list.source.total === 1 ? 'item' : 'items'}` : undefined;
  return (
    <div className="work-page qp">
      <PageHeader
        tile={{ form: 'search' }}
        title={m.title}
        sub={[
          ...m.words,
          m.space ? (
            <>
              in{' '}
              <a className="link" href={m.space.href}>
                {m.space.name}
              </a>
            </>
          ) : null,
        ]}
        actions={
          <>
            <ViewTabs label={m.tabs.label} tabs={m.tabs.tabs} />
            {m.board ? <MenuButton label="⋯" ariaLabel="More" align="right" items={[{ label: 'Open on the Work tab', href: m.board }]} /> : null}
          </>
        }
      />
      <ControlLine>
        <ViewsStrip v={m.views} {...(m.tally ? { after: <Tally t={m.tally} /> } : {})} />
        <FilterBarView key={m.filter.query} f={m.filter} {...(count ? { count } : {})} {...(m.save ? { after: <SaveChanges m={m} s={m.save} /> } : {})} />
        <div className="wk-tools">
          <Facets facets={m.facets} />
          <span className="sp" />
          {m.pop && m.list ? <ListTools o={m.list.source.options} pop={m.pop} /> : null}
        </div>
      </ControlLine>
      {said ? <Alert live>{said}</Alert> : null}
      {m.list ? <ListEngine src={m.list.source} d={m.list.display} picked={picked} pick={pick} clear={clear} say={setSaid} /> : null}
      <p className="none-here">
        Agents read this search as <code>queries/{m.slug}</code>. Anyone with the link sees only the items they may open.
      </p>
    </div>
  );
}
