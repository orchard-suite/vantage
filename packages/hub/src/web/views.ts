/**
 * Every page's view, by kind (VAN-5026): what a page's route answers under
 * its frame, and what the app draws it with. A new page is one more member
 * here, one route that sends it, and one view in the app.
 */
import type { YourToolsModel } from './your-tools.ts';
import type { FrictionModel } from './friction-page.ts';
import type { FrictionRoomModel } from './friction-room.ts';
import type { SearchModel } from './search-model.ts';
import type { LibraryModel } from './library-model.ts';
import type { BundleView } from '../bundles/view.ts';
import type { DeskModel } from './desk-model.ts';
import type { TodayModel } from './today-model.ts';
import type { DashboardModel } from './dashboard-model.ts';
import type { GoalsPlaceModel } from './goals-place-model.ts';
import type { EmptySpaceView, RoomView, SpaceTabsModel } from './room-page.ts';
import type { SpaceHead } from './space-head.ts';
import type { JournalModel } from './journal-page.ts';
import type { AnalyticsModel } from './analytics-page.ts';
import type { WorkHeadModel } from './work-head.ts';
import type { ItemModel } from './item-model.ts';
import type { WorkView } from './work-page.ts';
import type { SpaceWorkView } from './space-work.ts';
import type { TextPageModel } from './text-page.ts';
import type { QueryPage } from './query-page.ts';
import type { PublicItemModel, RequestSide } from './public-item.ts';
import type { RequestModel } from './request-model.ts';
import type { ApprovalModel } from './approval-model.ts';
import type { PartsModel } from './item-tree.ts';
import type { PlanPageModel } from './plan-page.ts';
import type { MapModel } from './map-page.ts';
import type { GoalsModel } from './goal-view.ts';
import type { StyleBuilderModel } from './style-builder.ts';
import type { TimeModel } from './time-model.ts';
import type { GoView } from '../go/routes.ts';
import type { AdminJobsPage, JobsPage, SpaceJobsPage } from './jobs.ts';
import type { ShowcasePage, ShowcasesPage } from './showcases-page.ts';
import type { FilesView, FileView } from './files-routes.ts';
import type { SettingsHomeModel } from './settings-model.ts';
import type { PrefsModel } from './settings-prefs.ts';
import type { NotifyModel } from './settings-notify.ts';
import type { TokensModel } from './settings-tokens.ts';
import type { SpaceSettingsModel } from './space-settings.ts';
import type { SproutCardModel, SproutEngineModel, SproutReadsModel, SproutTalkModel, SproutVoiceModel, SproutWordsModel, TeamVoiceModel, YourSproutModel } from './your-sprout.ts';
import type { AdminWorkspacesModel } from './admin.ts';
import type { AdminHubModel } from './hub-settings-room.ts';
import type { RecordsRoomModel } from './records-room.ts';
import type { ConnectorsModel } from './connectors-room.ts';
import type { KeysModel } from './keys-room.ts';
import type { LifecycleModel } from './lifecycle-room.ts';
import type { PaneModel } from './admin-pane/shape.ts';
import type { AdminWorkspaceModel } from './admin-workspace.ts';
import type { AdminAreaModel, AreaLine, FoldOffer } from './admin-areas.ts';
import type { LimitsModel, MoneyHead } from './money.ts';
import type { MoneyItems } from './money-items.ts';
import type { MoneyJobsModel } from './money-jobs.ts';
import type { JobPageModel } from './money-job.ts';
import type { HealthRoomModel } from './admin-load.ts';
import type { OrgModel } from './organization.ts';
import type { AdminGuideModel } from './admin-guide.ts';
import type { ChangesModel } from './changes-shape.ts';
import type { AdminSproutModel } from './admin-sprout.ts';
import type { ConsolePage } from './sprout-console/blocks.ts';
import type { SproutTabbed } from './sprout-paths.ts';
import type { SproutRecordsView } from '../sprout/record-routes.ts';
import type { RecordsView } from './records-page.ts';
import type { RecordView } from './record-view.ts';
import type { RecordTiesView } from './record-ties.ts';
import type { DocView } from './doc-page.ts';
import type { NewView } from './new-page.ts';
import type { StandardView } from './standard-page.ts';
import type { ExceptionView } from './exception-page.ts';
import type { FrontView, LibraryView } from './standards-library-page.ts';
import type { Rests, WhyPage } from './rests.ts';
import type { ConflictPage } from './conflict-page.ts';
import type { FlowView, NewKindView } from './flow-page.ts';
import type { ImportView } from './import-page.ts';
import type { ApiView } from './api-page.ts';
import type { AgentsView } from './agents-list.ts';
import type { AgentView } from './agents-page.ts';
import type { DelegationView } from './delegation-editor.ts';
import type { RunView } from './run-page.ts';
import type { SproutView } from '../sprout/contract.ts';
import type { PackModel } from './goal-pack-view.ts';
import type { GuideView } from './guide-model.ts';
import type { GuideCover } from './guide-routes.ts';
import type { PeoplePage } from './people-page.ts';
import type { SpaceActivityPage } from './space-activity.ts';
import type { BadgesPage, PersonPage } from './profile-page.ts';
import type { NamedList } from '../identity/linked.ts';
import type { Asked } from '../tracking/asked.ts';
import type { ServiceDeskPage } from './service-desk-page.ts';
import type { TicketPage } from './ticket-page.ts';
import type { PlaybookPage } from './playbook-page.ts';
import type { DeskCustomerPage, DeskCustomersPage } from './desk-customers-page.ts';
import type { DeskNumbersPage, DeskPersonPage } from './desk-numbers-page.ts';
import type { DeskTeamPage } from './desk-team-page.ts';
import type { StakeholderPage } from './stakeholder-page.ts';
import type { ThingPage } from './thing-page.ts';
import type { AdminBadgesModel } from './admin-badges.ts';
import type { ViewTab } from './view-tabs.ts';

export type View =
  | ({ readonly kind: 'search' } & SearchModel)
  | ({ readonly kind: 'library' } & LibraryModel) | ({ readonly kind: 'bundle' } & BundleView)
  | ({ readonly kind: 'desk' } & DeskModel)
  | ({ readonly kind: 'today' } & TodayModel)
  | ({ readonly kind: 'dashboard' } & DashboardModel)
  | ({ readonly kind: 'goals-place' } & GoalsPlaceModel)
  | ({ readonly kind: 'room' } & RoomView)
  | ({ readonly kind: 'guide' } & GuideView)
  | { readonly kind: 'guide-cover'; readonly head: SpaceHead; readonly tabs: SpaceTabsModel; readonly cover: GuideCover }
  | ({ readonly kind: 'space-empty' } & EmptySpaceView)
  | ({ readonly kind: 'journal'; readonly head: SpaceHead } & JournalModel)
  | { readonly kind: 'friction'; readonly friction: FrictionModel }
  | { readonly kind: 'analytics'; readonly head?: SpaceHead; readonly work?: WorkHeadModel; readonly title?: string; readonly analytics?: AnalyticsModel }
  | { readonly kind: 'item'; readonly item: ItemModel; readonly ask?: RequestSide; /** What names it. */ readonly named?: NamedList; /** What it rests on, and what of that moved (VAN-3221). */ readonly rests?: Rests }
  /** A request, or a roadmap item for a stakeholder, as its public view shows it (VAN-3155). */
  | { readonly kind: 'asked'; readonly ask: PublicItemModel }
  /** A space as its stakeholder opens it (VAN-3155). */
  | ({ readonly kind: 'stakeholder' } & StakeholderPage)
  /** The queue of a service desk's people (VAN-5108). */
  | ({ readonly kind: 'service-desk' } & ServiceDeskPage)
  /** Who works a desk now, and what each has. */
  | ({ readonly kind: 'desk-customers' } & DeskCustomersPage)
  | ({ readonly kind: 'desk-customer' } & DeskCustomerPage)
  | ({ readonly kind: 'desk-team' } & DeskTeamPage)
  | ({ readonly kind: 'desk-numbers' } & DeskNumbersPage)
  | ({ readonly kind: 'desk-person' } & DeskPersonPage)
  | ({ readonly kind: 'ticket' } & TicketPage)
  /** How a desk or a team works, and what is left to decide (VAN-3223). */
  | ({ readonly kind: 'playbook' } & PlaybookPage)
  /** Everything a person asked for, the home of one who writes in no space (VAN-3155 point 14). */
  | ({ readonly kind: 'your-requests' } & Asked)
  | { readonly kind: 'work'; readonly head: SpaceHead; readonly work: WorkView }
  | ({ readonly kind: 'space-work' } & SpaceWorkView)
  | ({ readonly kind: 'text' } & TextPageModel)
  | ({ readonly kind: 'query' } & QueryPage)
  | ({ readonly kind: 'request' } & RequestModel)
  /** One thing of the estate's catalog, with every item about it. */
  | ({ readonly kind: 'catalog-thing' } & ThingPage)
  | { readonly kind: 'approval'; readonly approval: ApprovalModel }
  | ({ readonly kind: 'parts' } & PartsModel)
  | ({ readonly kind: 'plan' } & PlanPageModel)
  | ({ readonly kind: 'map' } & MapModel)
  | ({ readonly kind: 'goals' } & GoalsModel)
  | ({ readonly kind: 'goal-pack' } & PackModel)
  | ({ readonly kind: 'style' } & StyleBuilderModel)
  | ({ readonly kind: 'time' } & TimeModel)
  | ({ readonly kind: 'jobs' } & JobsPage)
  | ({ readonly kind: 'space-jobs' } & SpaceJobsPage)
  | ({ readonly kind: 'people' } & PeoplePage)
  | ({ readonly kind: 'space-activity' } & SpaceActivityPage)
  | ({ readonly kind: 'person' } & PersonPage)
  | ({ readonly kind: 'badges' } & BadgesPage)
  | ({ readonly kind: 'admin-badges'; readonly tabs: readonly ViewTab[] } & AdminBadgesModel)
  | ({ readonly kind: 'showcases' } & ShowcasesPage)
  | ({ readonly kind: 'showcase' } & ShowcasePage)
  | ({ readonly kind: 'admin-jobs' } & AdminJobsPage)
  | ({ readonly kind: 'settings-home' } & SettingsHomeModel)
  | ({ readonly kind: 'prefs' } & PrefsModel)
  | ({ readonly kind: 'notify' } & NotifyModel)
  | ({ readonly kind: 'tokens' } & TokensModel)
  | ({ readonly kind: 'space-settings' } & SpaceSettingsModel)
  | ({ readonly kind: 'your-sprout' } & YourSproutModel)
  | ({ readonly kind: 'sprout-card' } & SproutCardModel)
  | ({ readonly kind: 'sprout-talk' } & SproutTalkModel)
  | ({ readonly kind: 'sprout-voice' } & SproutVoiceModel)
  | ({ readonly kind: 'sprout-words' } & SproutWordsModel)
  | ({ readonly kind: 'sprout-engine' } & SproutEngineModel)
  | ({ readonly kind: 'sprout-tools' } & YourToolsModel)
  | ({ readonly kind: 'sprout-reads'; readonly tabs: readonly ViewTab[] } & SproutReadsModel)
  | ({ readonly kind: 'team-voice' } & TeamVoiceModel)
  | ({ readonly kind: 'hub' } & PaneModel)
  | ({ readonly kind: 'admin-workspaces'; readonly areas?: readonly AreaLine[] } & AdminWorkspacesModel)
  | ({ readonly kind: 'admin-keys' } & KeysModel)
  | ({ readonly kind: 'admin-connectors' } & ConnectorsModel)
  | ({ readonly kind: 'admin-data' } & LifecycleModel)
  | ({ readonly kind: 'admin-hub' } & AdminHubModel)
  | { readonly kind: 'admin-money-limits'; readonly limits: LimitsModel }
  | ({ readonly kind: 'admin-money-items'; readonly month: string; readonly months: readonly { readonly key: string; readonly label: string; readonly href: string }[] } & MoneyItems)
  | { readonly kind: 'admin-money-jobs'; readonly tabs: readonly ViewTab[]; readonly money: MoneyHead; readonly jobs: MoneyJobsModel }
  | { readonly kind: 'admin-money-job'; readonly job: JobPageModel }
  | ({ readonly kind: 'admin-health' } & HealthRoomModel)
  | ({ readonly kind: 'admin-workspace'; readonly areas?: readonly AreaLine[]; readonly fold?: FoldOffer } & AdminWorkspaceModel)
  | ({ readonly kind: 'admin-area' } & AdminAreaModel)
  | ({ readonly kind: 'admin-organization' } & OrgModel)
  | ({ readonly kind: 'admin-guide' } & AdminGuideModel)
  | ({ readonly kind: 'admin-records' } & RecordsRoomModel)
  | ({ readonly kind: 'admin-changes' } & ChangesModel)
  | ({ readonly kind: 'admin-friction' } & FrictionRoomModel)
  | { readonly kind: 'admin-friction-person'; readonly name: string; readonly friction: FrictionModel }
  | ({ readonly kind: 'admin-sprout' } & AdminSproutModel)
  | ({ readonly kind: 'sprout-console'; /** The tabs it leads. */ readonly tab?: SproutTabbed } & ConsolePage)
  | ({ readonly kind: 'records' } & RecordsView)
  | ({ readonly kind: 'record-ties' } & RecordTiesView)
  | ({ readonly kind: 'record'; /** What it rests on, and what of that moved (VAN-3221). */ readonly rests?: Rests } & RecordView)
  | ({ readonly kind: 'doc' } & DocView)
  | ({ readonly kind: 'new' } & NewView)
  | ({ readonly kind: 'standard' } & StandardView)
  | ({ readonly kind: 'exception' } & ExceptionView)
  | ({ readonly kind: 'standards' } & LibraryView)
  | ({ readonly kind: 'scope-front' } & FrontView)
  | ({ readonly kind: 'conflict'; /** Passages their record no longer says, a sentence each (VAN-3221). */ readonly moved?: readonly string[] } & ConflictPage)
  | ({ readonly kind: 'why' } & WhyPage)
  | ({ readonly kind: 'flow' } & FlowView)
  | ({ readonly kind: 'new-kind' } & NewKindView)
  | ({ readonly kind: 'import' } & ImportView)
  | ({ readonly kind: 'api' } & ApiView)
  | ({ readonly kind: 'agents' } & AgentsView)
  | ({ readonly kind: 'agent' } & AgentView)
  | ({ readonly kind: 'delegation' } & DelegationView)
  | ({ readonly kind: 'run' } & RunView)
  | ({ readonly kind: 'sprout' } & SproutView)
  | ({ readonly kind: 'sprout-records' } & SproutRecordsView)
  | ({ readonly kind: 'files' } & FilesView)
  | ({ readonly kind: 'file' } & FileView)
  | ({ readonly kind: 'go' } & GoView)
  | { readonly kind: 'kit' };

export type ViewKind = View['kind'];
export type ViewOf<K extends ViewKind> = Extract<View, { readonly kind: K }>;
