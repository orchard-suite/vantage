/**
 * A space's page (VAN-5017, VAN-5059 point 12; room-page.ts reads it): its
 * head, then its tabs, its Overview first and each other dashboard it owns
 * beside it, its boards after a rule, and the dashboard open under them.
 * The Overview is the space's own parts as widgets (`widgets/space.tsx`),
 * laid out by the hub until the owner customizes it. The owner makes the
 * space's dashboards here, and every member gets them beside Today.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SpaceHead } from '../../../hub/src/web/space-head.ts';
import type { SpaceTabsModel } from '../../../hub/src/web/room-page.ts';
import type { ViewTab } from '../../../hub/src/web/view-tabs.ts';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { Scopes, SpaceAbout, SpaceAbove, SpaceBadges, SpaceHeader } from './space-head.tsx';
import { DashboardView } from './dashboard.tsx';
import { NewDashboard } from './home-tabs.tsx';

type Room = ViewOf<'room'>;

/** The space's tab row: its dashboards, then its boards and its program's guide. `at` is the dashboard open, none on the guide's tab. */
export function SpaceTabs({ m, head, at }: { readonly m: SpaceTabsModel; readonly head: SpaceHead; readonly at?: string }) {
  const row: ViewTab[] = [
    ...(m.person ?? m.tabs.map((t, i): ViewTab => ({ label: t.name, href: t.href, icon: i === 0 ? 'layers' : 'grid', ...(t.slug === at ? { current: true } : {}) }))),
    ...(m.boards ? [{ label: 'Boards', href: m.boards, icon: 'board', sep: true } satisfies ViewTab] : []),
    ...(m.guide ? [{ label: 'Guide', href: m.guide, icon: 'book', ...(m.boards ? {} : { sep: true }), ...(at === undefined ? { current: true } : {}) } satisfies ViewTab] : []),
  ];
  return (
    <div className="hb-tabs">
      <ViewTabs label={`${head.name}'s dashboards`} tabs={row} />
      {m.canMake && at !== undefined ? <NewDashboard workspace={head.slug} /> : null}
    </div>
  );
}

export function RoomView({ view: m }: { readonly view: Room }) {
  const h = m.head;
  return (
    <div className="room">
      <SpaceAbove h={h} />
      <DashboardView
        board={m.board}
        bar={<SpaceTabs m={m} head={h} at={m.board.slug} />}
        gone={`/w/${encodeURIComponent(h.slug)}`}
        hidden={m.hidden}
        // The Overview's first screen is its data (VAN-5067): where the space sits and who can see it read under About this page, and only a pill that warns stays on the title.
        head={({ actions, from, mode, line }) => <SpaceHeader h={h} sub={h.pills.some((p) => p.warn) || h.mirror || h.under || h.copies.length ? [<SpaceBadges key="b" h={h} quiet />] : []} actions={actions} mode={mode} {...(line ? { line } : {})} about={<SpaceAbout h={h} from={from} />} />}
      />
      {h.scopes.length ? (
        <section className="room-about" aria-label="About this space">
          <Scopes scopes={h.scopes} />
        </section>
      ) : null}
    </div>
  );
}
