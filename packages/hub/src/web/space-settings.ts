/**
 * A space's settings at /settings/spaces/:slug, under the one Settings nav
 * (VAN-5017): its name and where it sits, its members (authors only, as in
 * the API), its kinds of work, its connectors and publications, its
 * journal, who does each step of its work (VAN-3135), its groups of
 * askers (VAN-3155), what agents may
 * spend building in it, who rules its
 * records (VAN-2017), and its source and access. Its owner reaches it from Spaces you own; anyone who may
 * open the space may read it, and the old workspace tabs send here. A
 * restricted area keeps only its name and place, and its journal (VAN-2025).
 */
import { everyoneArea } from '../areas/area.ts';
import { isWorkspaceOwner, type AccessibleWorkspace } from '../authz.ts';
import type { WorkspaceScope } from '../scopes/outline.ts';
import type { MirrorView } from '../workspace-mirror.ts';
import type { AuthorityView } from '../governance/workspace-authority.ts';
import type { Member, PendingInvite, WorkspacePublication, WorkspaceSource } from './workspace-data.ts';
import { teamVoiceHref, type SettingsSection } from './settings-model.ts';
import { accessModel, lockModel, trackerName, type AccessModel, type LockModel } from './mirror-view.ts';
import type { MoveReport } from '../sources/move-report.ts';
import { authorityModel, type AuthorityModel } from './authority.ts';
import { spaceName } from './library.ts';
import { connectorCards, journalModel, membersModel, publicationLines, type ConnectorCard, type JournalModel, type KindSetup, type MembersModel, type PublicationLine } from './space-settings-parts.ts';
import { generalModel, spaceNotifyModel, type GeneralModel, type ScopeChoice, type SpaceNotifyModel } from './space-settings-general.ts';
import type { BuilderLimitsModel } from './builder-limits.ts';
import type { StepLevels } from '@vantage/model';
import type { DeskPerson } from '../service-desk/roster.ts';
import type { HelpDocument } from '../tracking/help-pages.ts';
import type { LaneView } from '../tracking/lanes.ts';
import { instructionsAddress } from '../sprout/layers-text.ts';
import { when } from './library.ts';

/**
 * Who does each step of the space's work (VAN-3134, VAN-3135), read as one
 * kind of setting: triage by its installed agent or a person, the plan
 * approved by the agent or a person, built work checked by proof, a second
 * agent, or a person. Only its owner and Platform admins change plan and check;
 * triage changes by installing the triage job.
 */
export interface StepsModel {
  readonly owner: boolean;
  readonly triage: 'agent' | 'person';
  readonly levels: StepLevels;
}

/** The groups of people who ask the space for work, highest first (VAN-3155); `own` when its owner set them, else the three every space starts with. */
export interface LanesModel {
  readonly owner: boolean;
  readonly own: boolean;
  readonly list: readonly LaneView[];
  /** A list in the catalog may hold a group of it (VAN-3163). */
  readonly lists?: true;
  /** The space is a person's own, so its one group is their manager's and nobody changes it. */
  readonly person?: true;
}

/** The space's own layer of Sprout's instructions (VAN-5042): its live text, its version, and who saved it. Owners change it; members read it. */
export interface SpaceSproutModel {
  readonly address: string;
  readonly owner: boolean;
  readonly text: string;
  /** 0 when the space has never said anything to Sprout. */
  readonly version: number;
  readonly at?: string;
  readonly when?: string;
  readonly by?: string;
  /** Who builds its items; none where the estate's shed declares no builder. */
  readonly builders?: SpaceBuildersModel;
}

/** The builder a start in the space takes, and the others a person may pick (named-builders.ts). */
export interface SpaceBuildersModel {
  /** Its own default, by name; none takes the nearest above it. */
  readonly own?: string;
  /** The one a start takes now, and where it comes from. */
  readonly takes?: { readonly name: string; readonly from: string };
  /** The others it names. */
  readonly others: readonly string[];
  /** Every builder the shed declares, for whoever may set it. */
  readonly all: readonly string[];
}

/** The move report as the page draws it. */
export interface MoveModel {
  readonly tracker: string;
  readonly project: string;
  /** When the team's use was read. */
  readonly when: string;
  readonly report: MoveReport;
}

export interface SpaceSettingsModel {
  readonly slug: string;
  readonly name: string;
  readonly spaceKind: AccessibleWorkspace['kind'];
  /** The line under the title: what the page holds for this reader. */
  readonly sub: string;
  readonly lock?: LockModel;
  readonly general: GeneralModel;
  /** Its members and invites, for an author. */
  readonly members?: MembersModel;
  /** Who works, runs, and reads its service desk, for a team that takes requests (VAN-5108). */
  readonly desk?: DeskSettings;
  /** Its kinds of work, and whether the reader may add one. */
  readonly kinds?: { readonly add: boolean; readonly list: readonly KindSetup[] };
  readonly connectors?: { readonly approval: boolean; readonly cards: readonly ConnectorCard[] };
  readonly publications?: { readonly approval: boolean; readonly lines: readonly PublicationLine[] };
  readonly notify?: SpaceNotifyModel;
  readonly journal?: JournalModel;
  readonly steps?: StepsModel;
  readonly lanes?: LanesModel;
  /** The document everyone who may file here reads (VAN-3155), and the ones its owner may name. */
  readonly help?: HelpModel;
  /** The address it takes requests by mail at (VAN-3155). */
  readonly mail?: MailModel;
  readonly sprout?: SpaceSproutModel;
  /** What agents may spend building in it, for its owner and admins. */
  readonly builders?: BuilderLimitsModel;
  /** Where a team space keeps the voice it publishes in (VAN-5097). */
  readonly voice?: string;
  readonly authority?: AuthorityModel;
  readonly access?: AccessModel;
  /** What its team uses in the tracker it copies, and what Vantage does in each thing's place. */
  readonly move?: MoveModel;
}

export interface DeskSettings {
  readonly owner: boolean;
  readonly people: readonly DeskPerson[];
  /** The phone queues it names; none where the estate keeps no calls in its catalog. */
  readonly phones?: readonly string[];
}

export interface HelpModel {
  readonly owner: boolean;
  readonly now?: HelpDocument & { readonly href: string };
  /** The space's documents that hold pages, by name. */
  readonly from: readonly HelpDocument[];
}

export interface MailModel {
  readonly owner: boolean;
  readonly now?: string;
}

/** What the page draws from, as the route reads it. */
export interface SpaceSettingsData {
  readonly workspace: AccessibleWorkspace;
  readonly user: { readonly id: string; readonly admin: boolean };
  /** The spaces the reader may open, for the one a copy sits under. */
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly members?: readonly Member[];
  readonly invites?: readonly PendingInvite[];
  readonly desk?: Omit<DeskSettings, 'owner'>;
  readonly sources: readonly WorkspaceSource[];
  readonly publications: readonly WorkspacePublication[];
  /** PUBLICATION_APPROVAL and CONNECTOR_APPROVAL: new ones wait for an admin. */
  readonly approvalRequired: boolean;
  readonly connectorApproval: boolean;
  readonly setup: readonly KindSetup[];
  /** The space's key code, and why it is not set by hand when it is not. */
  readonly code?: { readonly code: string; readonly fixed?: string };
  readonly authority?: AuthorityView;
  readonly source: MirrorView;
  /** Its move report, when it copies a tracker and one was kept. */
  readonly move?: MoveReport;
  readonly scope?: WorkspaceScope;
  readonly program?: WorkspaceScope;
  readonly ownerPerson?: { readonly name: string; readonly email: string | null };
  readonly scopes: readonly ScopeChoice[];
  readonly guestLinks: boolean;
  /** Whether a triage job is installed and on in the space (VAN-3134). */
  readonly triage: boolean;
  /** The level each step stands at in the space (VAN-3135). */
  readonly levels: StepLevels;
  /** Its lanes, each holder by name (VAN-3155). */
  readonly lanes: readonly LaneView[];
  /** The document it names as its help pages, and its own documents that hold pages. */
  readonly help?: HelpDocument;
  readonly paged: readonly HelpDocument[];
  /** Whether the hub takes mail at all: an admin joined it to Dispatch's mailbox. */
  readonly takesMail: boolean;
  /** Whether a list in the catalog may hold a group: the hub takes mail, and reads a catalog (VAN-3163). */
  readonly lists: boolean;
  /** Its builder limits, for a reader who may see them. */
  readonly builders?: BuilderLimitsModel;
  /** The live version of the space's layer of Sprout's instructions, when it has one. */
  readonly sprout?: { readonly text: string; readonly version: number; readonly at: Date; readonly by: string | null };
  /** Who builds its items, and whether the reader sets that and its instructions. */
  readonly spaceBuilders?: SpaceBuildersModel;
  readonly setsSprout?: boolean;
}

const SECTIONS: readonly SettingsSection[] = [
  { label: 'General', id: 'sp-general' },
  { label: 'Members', id: 'sp-members' },
  { label: 'Service desk', id: 'sp-desk' },
  { label: 'Kinds of work', id: 'sp-kinds' },
  { label: 'Who does each step', id: 'sp-steps' },
  { label: 'Who asks', id: 'sp-lanes' },
  { label: 'Help pages', id: 'sp-help' },
  { label: 'Requests by mail', id: 'sp-mail' },
  { label: 'Builder limits', id: 'sp-builders' },
  { label: 'Sprout', id: 'sp-sprout' },
  { label: 'Publishing voice', id: 'sp-voice' },
  { label: 'Connectors', id: 'sp-connectors' },
  { label: 'Publications', id: 'sp-pubs' },
  { label: 'Notifications', id: 'sp-notify' },
  { label: 'Journal', id: 'sp-journal' },
  { label: 'Authority', id: 'sp-authority' },
  { label: 'Source and access', id: 'sp-access' },
  { label: 'Move report', id: 'sp-move' },
];

/** The sections the page holds, in the nav's order. */
export function spaceSections(m: SpaceSettingsModel): SettingsSection[] {
  const has: Readonly<Record<string, boolean>> = {
    'sp-general': true,
    'sp-members': m.members !== undefined,
    'sp-desk': m.desk !== undefined,
    'sp-kinds': m.kinds !== undefined,
    'sp-steps': m.steps !== undefined,
    'sp-lanes': m.lanes !== undefined,
    'sp-help': m.help !== undefined,
    'sp-mail': m.mail !== undefined,
    'sp-builders': m.builders !== undefined,
    'sp-sprout': m.sprout !== undefined,
    'sp-voice': m.voice !== undefined,
    'sp-connectors': m.connectors !== undefined,
    'sp-pubs': m.publications !== undefined,
    'sp-notify': m.notify !== undefined,
    'sp-journal': m.journal !== undefined,
    'sp-authority': m.authority !== undefined,
    'sp-access': m.access !== undefined,
    'sp-move': m.move !== undefined,
  };
  return SECTIONS.filter((s) => has[s.id]);
}

export function spaceSettingsModel(d: SpaceSettingsData, now = Date.now()): SpaceSettingsModel {
  const ws = d.workspace;
  const name = spaceName(ws, d.user.id);
  const owner = isWorkspaceOwner({ userId: d.user.id, ...(d.user.admin ? { system: 'platform' as const } : {}) }, ws);
  // The restricted area is a part of its person's space (VAN-2025): none of a team space's setup, and nothing that sends its content out.
  const area = ws.kind === 'area';
  const lock = lockModel(ws, d.source);
  const sprout: SpaceSproutModel = { address: instructionsAddress(ws.slug), owner: d.setsSprout ?? owner, text: d.sprout?.text ?? '', version: d.sprout?.version ?? 0, ...(d.sprout ? { at: d.sprout.at.toISOString(), when: when(d.sprout.at, now), ...(d.sprout.by ? { by: d.sprout.by } : {}) } : {}), ...(d.spaceBuilders ? { builders: d.spaceBuilders } : {}) };
  const sisters = d.workspaces.filter((w) => w.id !== ws.id && w.kind === 'team' && !w.sister_id).map((w) => ({ slug: w.slug, name: w.name }));
  return {
    slug: ws.slug,
    name,
    spaceKind: ws.kind,
    sub: area ? (ws.owner_user_id ? 'Shared with you and your own agents.' : everyoneArea(ws) ? 'The whole organization reads this area, and the authors of its space write it.' : 'An area of its space. Its space’s owner clears people for it and names its steward.') : owner ? 'Members, work, connectors, publishing, and who approves its decisions.' : 'How this space is set. Its owner and authors change it.',
    ...(lock ? { lock } : {}),
    general: generalModel({ workspace: ws, name, owner, scopes: d.scopes, setup: d.setup, guestLinks: d.guestLinks, ...(d.code ? { code: d.code } : {}), ...(d.ownerPerson ? { ownerPerson: d.ownerPerson } : {}), ...(d.scope ? { scope: d.scope } : {}), ...(d.program ? { program: d.program } : {}) }),
    ...(!area && d.members ? { members: membersModel(ws, d.members, d.invites ?? [], owner, d.user.id, ws.kind !== 'personal' && d.setup.some((k) => k.door)) } : {}),
    ...(d.desk && ws.kind === 'team' && d.setup.some((k) => k.door) ? { desk: { owner, ...d.desk } } : {}),
    ...(area
      ? // An area of a team's space holds a layer of its own; a person's own area holds none.
        ws.owner_user_id ? {} : { sprout }
      : {
          kinds: { add: ws.role === 'author', list: d.setup },
          steps: { owner, triage: d.triage ? 'agent' : 'person', levels: d.levels },
          lanes: ws.kind === 'personal' ? { owner: false, own: false, list: d.lanes, person: true as const } : { owner, own: ws.settings['lanes'] !== undefined, list: d.lanes, ...(d.lists ? { lists: true as const } : {}) },
          ...(ws.kind !== 'personal' && d.setup.some((k) => k.door) ? { help: { owner, ...(d.help ? { now: { ...d.help, href: `/w/${encodeURIComponent(ws.slug)}/${encodeURIComponent(d.help.slug)}` } } : {}), from: d.paged } } : {}),
          ...(d.takesMail && ws.kind === 'team' && d.setup.some((k) => k.door) ? { mail: { owner, ...(typeof ws.settings['mail'] === 'string' ? { now: ws.settings['mail'] } : {}) } } : {}),
          ...(d.builders ? { builders: d.builders } : {}),
          sprout,
          ...(ws.kind === 'team' ? { voice: teamVoiceHref(ws.slug) } : {}),
          connectors: { approval: d.connectorApproval, cards: connectorCards(ws, d.sources, d.connectorApproval, now) },
          publications: { approval: d.approvalRequired, lines: publicationLines(ws, d.publications, d.approvalRequired, now) },
          notify: spaceNotifyModel(ws),
          ...(d.authority ? { authority: authorityModel(d.authority) } : {}),
          access: accessModel(ws, d.source, d.user, sisters),
          ...(d.move && d.source.mirror ? { move: { tracker: trackerName(d.source.mirror.tracker), project: d.source.mirror.project, when: when(new Date(d.move.read), now), report: d.move } } : {}),
        }),
    ...(ws.kind === 'team' || owner ? { journal: journalModel(ws, owner) } : {}),
  };
}
