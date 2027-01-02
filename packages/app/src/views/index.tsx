/**
 * Every page's view by its kind (VAN-5026): the hub names the kind in a
 * page's model, and the app draws it with the view here. The table is
 * typed so a kind the hub sends always has its view.
 */
import { SproutToolsView } from './your-tools.tsx';
import type { ComponentType } from 'react';
import type { View, ViewKind, ViewOf } from '../../../hub/src/web/views.ts';
import { SearchView } from './search.tsx';
import { LibraryView } from './library.tsx';
import { BundleView } from './bundle.tsx';
import { TodayView } from './today.tsx';
import { DashboardPage } from './dashboard.tsx';
import { GoalsPlaceView } from './goals-place.tsx';
import { DeskView } from './desk.tsx';
import { RoomView } from './room.tsx';
import { GuideView } from './guide.tsx';
import { GuideCoverView } from './guide-cover.tsx';
import { SpaceEmptyView } from './space-empty.tsx';
import { JournalView } from './journal.tsx';
import { AnalyticsView } from './analytics.tsx';
import { FrictionView } from './friction.tsx';
import { FrictionPersonView, FrictionRoomView } from './friction-room.tsx';
import { AskedView } from './asked.tsx';
import { ServiceDeskView } from './service-desk.tsx';
import { TicketView } from './ticket.tsx';
import { PlaybookView } from './playbook.tsx';
import { StakeholderView } from './stakeholder.tsx';
import { ItemView } from './item.tsx';
import { WorkView } from './work.tsx';
import { SpaceWorkView } from './space-work.tsx';
import { TextPageView } from './text-page.tsx';
import { QueryView } from './query.tsx';
import { RequestView } from './request.tsx';
import { CatalogThingView } from './catalog-thing.tsx';
import { ApprovalView } from './approval.tsx';
import { PartsView } from './parts.tsx';
import { SprintPage } from './plan-centre.tsx';
import { MapView } from './orchestrate.tsx';
import { GoalsView } from './goals.tsx';
import { GoalPackView } from './goal-pack.tsx';
import { StyleBuilder } from './style-builder.tsx';
import { TimeView } from './time.tsx';
import { AdminJobsView, JobsView, SpaceJobsView } from './jobs.tsx';
import { ShowcasesView } from './showcases.tsx';
import { ShowcaseView } from './showcase.tsx';
import { SproutCardView } from './sprout-card.tsx';
import { SproutTalkView } from './sprout-talk.tsx';
import { SproutVoiceView } from './sprout-voice.tsx';
import { TeamVoiceView } from './team-voice.tsx';
import { SproutEngineView, SproutReadsView, SproutWordsView, YourSproutView } from './your-sprout.tsx';
import { NotifyView, SettingsHomeView } from './settings-home.tsx';
import { PrefsView } from './prefs.tsx';
import { TokensView } from './tokens.tsx';
import { SpaceSettingsView } from './space-settings.tsx';
import { AdminWorkspaces } from './admin-console.tsx';
import { AdminHub } from './admin-hub-settings.tsx';
import { AdminBadgesView } from './admin-badges.tsx';
import { BadgesView } from './badges.tsx';
import { PeopleView } from './people.tsx';
import { SpaceActivityView } from './space-activity.tsx';
import { PersonView } from './person.tsx';
import { AdminKeys } from './admin-keys.tsx';
import { AdminConnectors } from './admin-connectors.tsx';
import { AdminData } from './admin-lifecycle.tsx';
import { ControlRoomView } from './control-room/index.tsx';
import { AdminWorkspace } from './admin-detail.tsx';
import { AdminArea } from './admin-areas.tsx';
import { AdminMoneyLimits } from './admin-money.tsx';
import { AdminMoneyItems } from './money-items.tsx';
import { AdminMoneyJobs } from './money-jobs.tsx';
import { AdminMoneyJob } from './money-job.tsx';
import { AdminChanges } from './admin-changes.tsx';
import { AdminSprout } from './admin-sprout.tsx';
import { SproutRecords } from './sprout-records.tsx';
import { AdminHealth } from './admin-load.tsx';
import { AdminOrganization } from './admin-organization.tsx';
import { AdminGuide } from './admin-guide.tsx';
import { AdminRecords } from './admin-records.tsx';
import { RecordsView } from './records.tsx';
import { RecordView } from './record.tsx';
import { RecordTiesView } from './record-ties.tsx';
import { DocView } from './doc.tsx';
import { NewView } from './new.tsx';
import { StandardView } from './standard.tsx';
import { ExceptionView } from './exception.tsx';
import { ScopeFrontView, StandardsView } from './standards.tsx';
import { WhyView } from './why.tsx';
import { ConflictView } from './conflict.tsx';
import { FlowView, NewKindView } from './flow.tsx';
import { ImportView } from './import.tsx';
import { ApiView } from './api.tsx';
import { AgentsView } from './agents.tsx';
import { AgentView } from './agent.tsx';
import { DelegationView } from './delegation.tsx';
import { RunView } from './run.tsx';
import { KitView } from './kit.tsx';
import { SproutView } from './sprout.tsx';
import { SproutConsoleView } from './sprout-console/page.tsx';
import { FilesView } from './files.tsx';
import { FileView } from './file.tsx';
import { GoView } from './go.tsx';
import { DeskCustomersView, DeskCustomerView } from './desk-customers.tsx';
import { DeskNumbersView } from './desk-numbers.tsx';
import { DeskPersonView } from './desk-person.tsx';
import { DeskTeamView } from './desk-team.tsx';
import { YourRequestsView } from './your-requests.tsx';

type Views = { readonly [K in ViewKind]: ComponentType<{ readonly view: ViewOf<K> }> };

const VIEWS: Views = {
  bundle: BundleView,
  desk: DeskView,
  today: TodayView,
  dashboard: DashboardPage,
  'goals-place': GoalsPlaceView,
  library: LibraryView,
  search: SearchView,
  room: RoomView,
  people: PeopleView,
  'space-activity': SpaceActivityView,
  person: PersonView,
  badges: BadgesView,
  guide: GuideView,
  'guide-cover': GuideCoverView,
  'space-empty': SpaceEmptyView,
  journal: JournalView,
  analytics: AnalyticsView,
  friction: FrictionView,
  item: ItemView,
  asked: AskedView,
  stakeholder: StakeholderView,
  'service-desk': ServiceDeskView,
  'desk-customers': DeskCustomersView,
  'desk-customer': DeskCustomerView,
  'desk-team': DeskTeamView,
  'desk-numbers': DeskNumbersView,
  'desk-person': DeskPersonView,
  ticket: TicketView,
  playbook: PlaybookView,
  'your-requests': YourRequestsView,
  work: WorkView,
  'space-work': SpaceWorkView,
  text: TextPageView,
  query: QueryView,
  request: RequestView,
  'catalog-thing': CatalogThingView,
  approval: ApprovalView,
  parts: PartsView,
  plan: SprintPage,
  map: MapView,
  goals: GoalsView,
  'goal-pack': GoalPackView,
  style: StyleBuilder,
  time: TimeView,
  jobs: JobsView,
  'space-jobs': SpaceJobsView,
  showcases: ShowcasesView,
  showcase: ShowcaseView,
  'admin-jobs': AdminJobsView,
  'settings-home': SettingsHomeView,
  prefs: PrefsView,
  'your-sprout': YourSproutView,
  'sprout-card': SproutCardView,
  'sprout-talk': SproutTalkView,
  'sprout-voice': SproutVoiceView,
  'sprout-words': SproutWordsView,
  'sprout-engine': SproutEngineView,
  'sprout-reads': SproutReadsView,
  'sprout-tools': SproutToolsView,
  'team-voice': TeamVoiceView,
  notify: NotifyView,
  tokens: TokensView,
  'space-settings': SpaceSettingsView,
  hub: ControlRoomView,
  'admin-workspaces': AdminWorkspaces,
  'admin-badges': AdminBadgesView,
  'admin-keys': AdminKeys,
  'admin-connectors': AdminConnectors,
  'admin-data': AdminData,
  'admin-hub': AdminHub,
  'admin-money-limits': AdminMoneyLimits,
  'admin-money-items': AdminMoneyItems,
  'admin-money-jobs': AdminMoneyJobs,
  'admin-money-job': AdminMoneyJob,
  'admin-health': AdminHealth,
  'admin-workspace': AdminWorkspace,
  'admin-area': AdminArea,
  'admin-organization': AdminOrganization,
  'admin-guide': AdminGuide,
  'admin-records': AdminRecords,
  'admin-changes': AdminChanges,
  'admin-friction': FrictionRoomView,
  'admin-friction-person': FrictionPersonView,
  'admin-sprout': AdminSprout,
  'sprout-console': SproutConsoleView,
  'sprout-records': SproutRecords,
  records: RecordsView,
  record: RecordView,
  'record-ties': RecordTiesView,
  doc: DocView,
  new: NewView,
  standard: StandardView,
  exception: ExceptionView,
  standards: StandardsView,
  'scope-front': ScopeFrontView,
  conflict: ConflictView,
  why: WhyView,
  flow: FlowView,
  'new-kind': NewKindView,
  import: ImportView,
  api: ApiView,
  agents: AgentsView,
  agent: AgentView,
  delegation: DelegationView,
  run: RunView,
  kit: KitView,
  sprout: SproutView,
  files: FilesView,
  file: FileView,
  go: GoView,
};

/** Every page's kind the app draws. */
export const VIEW_KINDS = Object.keys(VIEWS) as readonly ViewKind[];

/** Kinds whose view reads the address itself, and stays mounted as the reader moves between its pages. */
const STAYS: ReadonlySet<ViewKind> = new Set<ViewKind>(['sprout', 'hub']);

/** Kinds that are one page whatever their address asks of it, so what the reader types in it stays as the rows change. */
const PATHS: ReadonlySet<ViewKind> = new Set<ViewKind>(['records']);

/** Kinds that hold the one work list: another view or filter of it is the same page, so its menus, its place, and an item open beside it stay. */
const LISTS: ReadonlySet<ViewKind> = new Set<ViewKind>(['map', 'space-work']);
/** What the work list keeps in the address. */
const LIST_KEEPS = ['view', 'query', 'group', 'sort', 'cols', 'rows', 'all'] as const;

/** The address of a page that holds the work list, without what only narrows or draws the list. */
function listPage(href: string): string {
  const at = new URL(href, location.origin);
  for (const k of LIST_KEEPS) at.searchParams.delete(k);
  return at.pathname + at.search;
}

/** What a page's view is keyed by: its address, so another page starts fresh, or less of it when the view stays. */
export const viewKey = (kind: ViewKind, href: string | undefined): string | undefined => (STAYS.has(kind) ? kind : href && PATHS.has(kind) ? href.split('?', 1)[0] : href && LISTS.has(kind) ? listPage(href) : href);

/** The page's own body, under the frame. */
export function PageView({ view }: { readonly view: View }) {
  const V = VIEWS[view.kind] as ComponentType<{ readonly view: View }>;
  return <V view={view} />;
}
