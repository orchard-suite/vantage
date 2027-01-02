/**
 * A space's own Work (VAN-5073): the one work list over the space, under
 * one line that names it and holds its looks. The board keeps a page of
 * its own (work.tsx). Under the last row stands the way to plan the work
 * or hand it out in Orchestrate (VAN-3180), and, under a list of requests,
 * the space's front door with the lines its declines quote.
 */
import { useEffect } from 'react';
import type { SpaceWorkView as Model } from '../../../hub/src/web/space-work.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ViewTab } from '../../../hub/src/web/view-tabs.ts';
import { hrefOf, OzContext } from './orchestrate-kit.tsx';
import { useWorkPage } from './orchestrate.tsx';
import { HeldMail } from './held-mail.tsx';
import { SpaceAbove } from './space-head.tsx';
import { WorkLine } from './work-head.tsx';
import { rememberList } from './worklist/keep.ts';
import { WorkList } from './worklist/list.tsx';

export function SpaceWorkView({ view: v }: { readonly view: ViewOf<'space-work'> }) {
  const { oz, touch, toast } = useWorkPage(v.page);
  const { p } = oz;
  useEffect(() => {
    if (v.remember) void rememberList(v.page.kept);
  }, [v.remember, v.page.kept.place]);
  const lineup = p.sort === 'lineup';
  const tabs: readonly ViewTab[] = [
    { label: 'List', href: hrefOf(p, { sort: undefined }), icon: 'list', current: !lineup },
    { label: 'Board', href: `${p.base}?tab=work&view=board`, icon: 'board', current: false },
    ...(v.lineup ? [{ label: 'Lineup', href: hrefOf(p, { sort: 'lineup' }), icon: 'sort' as const, current: lineup }] : []),
  ];
  return (
    <OzContext.Provider value={oz}>
      <div className="wl-page fills" onPointerMove={touch} onPointerDown={touch} onKeyDown={touch}>
        <SpaceAbove h={v.head} />
        <WorkLine title="Work" words={v.none ? '' : v.words} label="Looks of the work" tabs={v.none ? [] : tabs} />
        {v.none ? (
          <p className="none-here">
            <b>No work list yet.</b>{' '}
            <a className="link" href={v.none.href}>
              Make one from a template
            </a>
            .
          </p>
        ) : (
          <WorkList foot={<Foot v={v} asks={oz.v.view === 'requests'} />} />
        )}
        {toast}
      </div>
    </OzContext.Provider>
  );
}

/** What stands under the last row. */
function Foot({ v, asks }: { readonly v: Model; readonly asks: boolean }) {
  const door = asks ? v.door : undefined;
  return (
    <div className="wl-foot">
      {door?.held ? <HeldMail space={v.page.space} /> : null}
      {door ? (
        <p>
          Members and the filers this space names file a request at{' '}
          <a className="link" href={`/request/${encodeURIComponent(v.page.space)}`}>
            /request/{v.page.space}
          </a>
          ; send them that link.{' '}
          <a className="link" href={`/settings/spaces/${encodeURIComponent(v.page.space)}#sp-members`}>
            Members
          </a>{' '}
          says who files.
        </p>
      ) : null}
      {door?.declines.length ? (
        <div>
          <b>Declined on a written line.</b> A line that is hit often may be a line to change.
          <ul>
            {door.declines.map((d) => (
              <li key={`${d.ref}:${d.quote}`}>
                {d.n} on {d.ref}, &ldquo;{d.quote}&rdquo;:{' '}
                {d.keys.map((k, i) => (
                  <span key={k.key}>
                    {i ? ', ' : ''}
                    <a className="link" href={k.href}>
                      {k.key}
                    </a>
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p>
        To plan this work or hand it out:{' '}
        <a className="link" href={v.orchestrate.href}>
          {v.orchestrate.text} →
        </a>
      </p>
    </div>
  );
}
