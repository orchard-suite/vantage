/**
 * The sections of a space's settings (space-settings.ts) as models: its
 * members and invites, its kinds of work, its connectors, its
 * publications, its journal, and its activity. Each says what the
 * workspace holds and which writes the reader may make; every write goes
 * through the same API routes and checks as any client.
 */
import { isFilerRole } from '../filers.ts';
import { deploymentsText } from './admin-work.ts';
import { deleteRule, type AccessibleWorkspace, type DeleteRule } from '../authz.ts';
import { spaceApi, type MemberRole } from './space-words.ts';
import type { Activity, Member, PendingInvite, WorkspacePublication, WorkspaceSource } from './workspace-data.ts';
import { blockedReason } from '../publishing/repo.ts';
import { connectorBlocked } from '../sources/repo.ts';
import { BACKGROUND_WRITERS, MEMBER_WRITERS, TOKEN_WRITERS, backgroundWritersOn } from '../journal/writers.ts';
import { plural, when } from './library.ts';

/** A kind of work the space defines (VAN-3068): its address and name, its lifecycle in the flow editor, and the file that keeps it. */
export interface KindSetup {
  readonly address: string;
  readonly name: string;
  /** The kind's lifecycle in the flow editor. */
  readonly flow: string;
  /** The document that keeps its definition, when it has one. */
  readonly document?: string;
  readonly items: number;
  /** It is the space's request kind, its front door (VAN-3103), so the space names its filers (VAN-2027). */
  readonly door?: true;
  /** Built on the shipped goal (VAN-3085): goals, not a board. */
  readonly goal?: true;
}

/** The roles a member may hold: a filer and a stakeholder only where the space has a front door to file into (VAN-2027, VAN-3155). */
const rolesOf = (door: boolean): readonly MemberRole[] => (door ? ['filer', 'stakeholder', 'viewer', 'author'] : ['viewer', 'author']);

/** One member or waiting invite, and what the reader may change of it. */
export interface MemberLine {
  readonly key: string;
  readonly name: string;
  /** A person's address, which their face is drawn from. */
  readonly who?: string;
  /** A person's face, or a team's or the organization's mark. */
  readonly face: 'user' | 'team' | 'org';
  readonly detail: string;
  /** How they are in: the owner, the org chart (with why), or words. */
  readonly how: { readonly owner: true } | { readonly tree: string } | { readonly text: string };
  readonly role: MemberRole;
  /** How a role change names them, and the roles it offers; absent where the role cannot change here. */
  readonly pick?: { readonly who: string; readonly roles: readonly MemberRole[] } | { readonly org: string; readonly roles: readonly MemberRole[] };
  /** Whether they may start builders here (VAN-2045): the owner always; else yes or no, with the call that changes it for a reader who may give it. */
  readonly starts: { readonly always: true } | { readonly on: boolean; readonly flip?: { readonly url: string; readonly who: string } };
  /** Takes them out: a grant removed (asking first) or an invite withdrawn. */
  readonly remove?: { readonly url: string; readonly label: 'Remove' | 'Withdraw'; readonly confirm?: string };
}

export interface MembersModel {
  /** A team space invites by email; a personal one says to make a team space. */
  readonly team: boolean;
  /** The roles an invite offers. */
  readonly roles: readonly MemberRole[];
  /** The space has a front door, and whether everyone in the organization may file through it. */
  readonly door?: { readonly orgFiles: boolean };
  /** The reader may change roles, so a grant the org chart keeps says a role set here is kept. */
  readonly author: boolean;
  readonly count: number;
  readonly rows: readonly MemberLine[];
  /** The reader says who starts builders here: its owner or a Platform admin. */
  readonly gives: boolean;
  /** Who may delete diagrams, in a team space; the owner sets it. */
  readonly deletes?: { readonly rule: DeleteRule; readonly edit: boolean };
}

export function membersModel(ws: AccessibleWorkspace, members: readonly Member[], invites: readonly PendingInvite[], owner: boolean, me: string, door = false): MembersModel {
  const author = ws.granted === 'author';
  const picker = (role: MemberRole, target: { readonly who: string } | { readonly org: string } | undefined): Pick<MemberLine, 'pick'> => (target && author ? { pick: { ...target, roles: rolesOf(door || isFilerRole(role)) } } : {});
  const rows: MemberLine[] = members.map((x) => {
    // A grant the tree keeps comes back on its next sync, so only a hand-set one is removed here; a role set here makes it hand-set, and the tree leaves it be.
    const tree = x.origin?.from === 'tree' ? x.origin.via : undefined;
    const how: MemberLine['how'] = x.owner ? { owner: true } : tree !== undefined ? { tree } : { text: x.manages ? "Manages the space's owner" : x.grant ? 'Named here' : 'Owns it' };
    const removable = !x.owner && x.grant && tree === undefined && !(x.kind === 'user' && x.subject === me);
    const target = x.who ? { who: x.who } : x.kind === 'org' && x.subject ? { org: x.subject } : undefined;
    return {
      key: x.grant ?? `${x.manages ? 'manager' : 'owner'}:${x.subject ?? x.name}`,
      name: x.name,
      ...(x.kind === 'user' && x.who ? { who: x.who } : {}),
      face: x.kind,
      detail: x.kind === 'team' ? 'Team' : x.kind === 'org' ? 'Everyone in the organization' : x.detail,
      how,
      role: x.owner ? 'author' : x.role,
      // Only an author by name holds the right, so the switch shows on no other row.
      starts: x.owner ? { always: true } : { on: x.starts === true, ...(owner && x.role === 'author' && x.kind !== 'org' && x.who ? { flip: { url: `${spaceApi(ws.slug)}/starters`, who: x.who } } : {}) },
      ...(x.owner ? {} : picker(x.role, target)),
      ...(removable ? { remove: { url: `${spaceApi(ws.slug)}/grants/${encodeURIComponent(x.grant!)}`, label: 'Remove' as const, confirm: `Remove ${x.name} from ${ws.name}?` } } : {}),
    };
  });
  for (const i of invites) rows.push({ key: `invite:${i.id}`, name: i.email, who: i.email, face: 'user', detail: 'Invited, not signed in yet', how: { text: 'An invite' }, role: i.role, starts: { on: false }, ...picker(i.role, { who: i.email }), remove: { url: `${spaceApi(ws.slug)}/invites/${encodeURIComponent(i.id)}`, label: 'Withdraw' } });
  return {
    team: ws.kind === 'team',
    roles: rolesOf(door),
    ...(door ? { door: { orgFiles: members.some((x) => x.kind === 'org' && x.role === 'filer') } } : {}),
    author,
    gives: owner,
    count: members.length,
    rows,
    ...(ws.kind === 'team' ? { deletes: { rule: deleteRule(ws), edit: owner } } : {}),
  };
}

/** A connector of the space, as its card reads. */
export interface ConnectorCard {
  readonly id: string;
  readonly name: string;
  readonly connector: string;
  /** `<connector> / <slug>`, and the app it signs in as. */
  readonly line: string;
  readonly clientId: string;
  readonly counts: { readonly entities: number; readonly relations: number; readonly bound: number };
  readonly deployments?: string;
  readonly error?: string;
  readonly pill: { readonly tone: '' | 'ok' | 'warn' | 'bad' | 'info'; readonly text: string };
  readonly last: string;
  readonly runs: string;
  /** Runs it now, for an author, when nothing stops it. */
  readonly run?: string;
}

export function connectorCards(ws: AccessibleWorkspace, list: readonly WorkspaceSource[], approval: boolean, now: number): ConnectorCard[] {
  return list.map(({ source: s, bound, pending, next, runRefused, deployments }) => {
    const last = s.last_run;
    const blocked = connectorBlocked(s, approval);
    const pill: ConnectorCard['pill'] =
      s.approval === 'stopped' ? { tone: 'bad', text: 'Stopped by an admin' }
      : blocked && s.enabled ? { tone: 'warn', text: 'Waiting for an admin' }
      : !s.enabled ? { tone: '', text: 'Paused' }
      : pending === 'running' ? { tone: 'info', text: 'Running' }
      : pending === 'queued' ? { tone: 'info', text: 'Queued' }
      : !last ? { tone: '', text: 'Never run' }
      : last.status === 'failed' ? { tone: 'bad', text: 'Failed' }
      : { tone: 'ok', text: 'Healthy' };
    return {
      id: s.id,
      name: s.name,
      connector: s.connector,
      line: `${s.connector} / ${s.slug}`,
      clientId: s.client_id,
      counts: { entities: last?.counts.entities ?? 0, relations: last?.counts.relations ?? 0, bound },
      ...(deployments ? { deployments: deploymentsText(deployments, now) } : {}),
      ...(last?.status === 'failed' && last.error ? { error: last.error } : {}),
      pill,
      last: last ? `Last run ${when(new Date(last.at), now).toLowerCase()}` : 'Never run',
      runs: s.every_minutes === null ? 'Runs on a runner of its own' : `Runs every ${plural(s.every_minutes, 'minute')}${next ? `, next in ${plural(Math.max(1, Math.round((next.getTime() - now) / 60_000)), 'minute')}` : ''}`,
      ...(ws.role === 'author' && !runRefused ? { run: `${spaceApi(ws.slug)}/connectors/${encodeURIComponent(s.id)}/run` } : {}),
    };
  });
}

function triggerText(t: WorkspacePublication['publication']['trigger']): string {
  if (t.kind === 'on-save') return 'On every new version';
  if (t.kind === 'schedule') return `On a schedule: ${t.cron}`;
  return 'When asked';
}

/** A publication of the space, as its row reads. */
export interface PublicationLine {
  readonly id: string;
  readonly name: string;
  readonly target: string;
  readonly what: string;
  readonly to: string;
  readonly pill: { readonly tone: '' | 'ok' | 'warn' | 'bad'; readonly text: string; readonly title?: string };
  readonly run?: { readonly url: string; readonly label: 'Run' | 'Retry' };
}

export function publicationLines(ws: AccessibleWorkspace, list: readonly WorkspacePublication[], approval: boolean, now: number): PublicationLine[] {
  return list.map(({ publication: p, sourceName }) => {
    const last = p.last_run;
    const blocked = blockedReason(p, approval);
    const pill: PublicationLine['pill'] =
      p.approval === 'stopped' ? { tone: 'bad', text: 'Stopped by an admin' }
      : blocked ? { tone: 'warn', text: 'Waiting for an admin' }
      : !p.enabled ? { tone: '', text: 'Paused' }
      : !last ? { tone: '', text: 'Not run yet' }
      : last.status === 'failed' ? { tone: 'bad', text: `Failed ${when(new Date(last.at), now).toLowerCase()}`, title: last.error ?? '' }
      : { tone: 'ok', text: when(new Date(last.at), now) };
    return {
      id: p.id,
      name: p.name,
      target: p.target,
      what: `${sourceName} as ${p.formats.join(', ').toUpperCase()}`,
      to: `${p.target}, ${triggerText(p.trigger).toLowerCase()}`,
      pill,
      ...(ws.role === 'author' && !blocked ? { run: { url: `${spaceApi(ws.slug)}/publications/${encodeURIComponent(p.id)}/run`, label: last?.status === 'failed' ? ('Retry' as const) : ('Run' as const) } } : {}),
    };
  });
}

/** A team space's journal (VAN-3083), or a personal space's background writers (VAN-2018); off by default, the owner's to turn on. */
export interface JournalModel {
  readonly team: boolean;
  /** The workspace setting it is. */
  readonly setting: string;
  readonly on: boolean;
  readonly owner: boolean;
  /** A team journal that is on: who its owner lets write it besides its workspace agent (VAN-2030), each a setting. */
  readonly writers?: readonly { readonly setting: string; readonly label: string; readonly words: string; readonly on: boolean }[];
}

export function journalModel(ws: AccessibleWorkspace, owner: boolean): JournalModel {
  const team = ws.kind === 'team';
  const on = team ? ws.settings['journal'] === 'on' : backgroundWritersOn(ws);
  const writers =
    team && on
      ? [
          { setting: MEMBER_WRITERS, label: 'Member writers', words: 'Its authors, and agents acting for them in a session they started, write the journal.', on: ws.settings[MEMBER_WRITERS] === 'on' },
          { setting: TOKEN_WRITERS, label: 'Token writers', words: 'An automation token made for this space alone, at author, writes the journal.', on: ws.settings[TOKEN_WRITERS] === 'on' },
        ]
      : undefined;
  return { team, setting: team ? 'journal' : BACKGROUND_WRITERS, on, owner, ...(writers ? { writers } : {}) };
}

const SAID: Readonly<Record<string, string>> = {
  'document.save': 'saved a new version of',
  'document.delete': 'deleted',
  'comment.create': 'commented on',
  'comment.update': 'edited a comment on',
  'comment.resolve': 'resolved a comment on',
  'comment.reopen': 'reopened a comment on',
  'comment.delete': 'deleted a comment on',
  'publication.create': 'set up',
  'publication.update': 'changed',
  'publication.delete': 'removed a publication',
  'publication.run': 'published',
  'publication.run.queue': 'asked to publish',
  'publication.approve': 'approved',
  'publication.stop': 'stopped',
  'workspace.create': 'created the space',
  'workspace.update': 'changed the space settings',
  'workspace.export': 'exported the space',
  'workspace.import': 'imported into the space',
  'workspace.review': 'reviewed the space',
  'decision.create': 'wrote the decision',
  'decision.update': 'refined the decision',
  'decision.supersede': 'superseded the decision',
  'decision.import': 'imported the decision',
  'registry.create': 'made the decision registry',
  'registry.update': 'changed the decision registry',
  'registry.import': 'imported decision records into',
  'grant.set': 'changed who has access',
  'grant.remove': "removed someone's access",
  'workspace.owner': 'handed the space to',
  'workspace.members': 'changed who has access',
  'workspace.starters': 'changed who may start builders',
  'workspace.place': 'changed where the space sits',
  'workspace.archive': 'archived the space',
  'voice.save': 'changed the publishing voice',
  'voice.study': "asked Sprout to study the team's pages",
};

export interface ActivityLine {
  readonly who: string;
  readonly verb: string;
  readonly subject?: string;
  readonly at: string;
  readonly when: string;
}

export function activityLines(list: readonly Activity[], now: number): ActivityLine[] {
  return list.map((a) => ({ who: a.who, verb: SAID[a.what] ?? a.what.replace(/\./g, ' '), ...(a.subject ? { subject: a.subject } : {}), at: a.at.toISOString(), when: when(a.at, now) }));
}
