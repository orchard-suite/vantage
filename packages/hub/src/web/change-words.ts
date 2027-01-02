/**
 * How an audit act reads in a sentence (VAN-5048 point 4): the verb for
 * each act the hub records, and a word for each kind of act a reader
 * filters by. An act with no verb here reads as its own name, spaced. A
 * verb that says `someone` or `something` names, in its place, the person
 * the act was about or the things it moved, when the act kept them.
 */

const VERBS: Readonly<Record<string, string>> = {
  'grant.set': 'changed who can open',
  'grant.remove': 'took away access to',
  'team.create': 'made the team',
  'team.member.add': 'added someone to',
  'team.member.remove': 'took someone out of',
  'user.update': 'changed the rights of',
  'words.read_as': 'read the instructions of',
  'sprout.person.persona': 'set the persona of',
  'person.department': 'picked the department of',
  'person.join': 'joined a name from an issue tracker to',
  'person.trim': 'asked for shorter instructions from',
  'person.reread': 'asked the computers to read again for',
  'policy.change': 'changed the ruling policy of',
  'ai.limits.set': 'set the model limits',
  'ai.limits.user.set': 'set the model limits of',
  'ai.limits.user.clear': 'put back the default limits of',
  'favorites.organization': 'changed the pinned spaces',
  'workspace.create': 'made',
  'workspace.update': 'changed',
  'workspace.archive': 'archived',
  'workspace.disable': 'deleted',
  'workspace.restore': 'restored',
  'workspace.purge': 'purged',
  'workspace.members': 'changed the members of',
  'workspace.owner': 'changed the owner of',
  'workspace.starters': 'changed who may start builders in',
  'workspace.desk': 'changed who works the service desk of',
  'workspace.playbook': 'changed the Playbook of',
  'agent.approve': 'approved a version of',
  'agent.access': 'changed who may use',
  'workspace.place': 'moved',
  'workspace.import': 'imported into',
  'workspace.export': 'exported',
  'workspace.review': 'reviewed',
  'connection.approve': 'approved',
  'connection.revoke': 'revoked',
  'standard.settings': 'changed the standard settings',
  'standard.publish': 'published a standard',
  'standard.exception': 'granted an exception in',
  'standard.exception.ask': 'asked for an exception in',
  'standard.ruling': 'ruled on',
  'scopes.write': 'changed the tree of areas',
  'tool.give': 'gave something to',
  'tool.take': 'took something back from',
  'tool.ask': 'asked for a second yes to give something to',
  'tool.gain': 'gave something to',
  'tool.lose': 'took something back from',
  'secret.put': 'set a secret',
  'secret.delete': 'removed a secret',
  'token.create': 'made a token',
  'token.revoke': 'revoked a token',
  'agent.revoke': 'disconnected an agent',
  'document.save': 'saved',
  'document.move': 'moved',
  'document.delete': 'deleted',
  'document.import': 'imported',
  'document.export': 'exported',
  'document.split': 'split',
  'decision.create': 'wrote',
  'decision.update': 'changed',
  'decision.approve': 'accepted',
  'decision.discard': 'discarded',
  'decision.move.citations': 'moved the citations of',
  'registry.create': 'made the registry',
  'registry.update': 'changed the registry',
  'registry.move': 'moved the registry',
  'registry.import': 'imported records into',
  'record.conflict': 'flagged a conflict in',
  'record.conflict.settle': 'settled a conflict in',
  'record.conflict.pick': 'picked a side in',
  reorganize: 'reorganized',
  'folder.create': 'made a folder in',
  'folder.update': 'changed a folder in',
  'tree.move': 'moved a thing in the tree of',
  'folder.delete': 'deleted a folder in',
  'comment.create': 'wrote a note on',
  'comment.update': 'edited a note on',
  'comment.delete': 'took back a note on',
  'comment.resolve': 'settled a note on',
  'comment.reopen': 'opened again a note on',
  'reaction.add': 'reacted on',
  'reaction.remove': 'took back a reaction on',
  'connector.create': 'made the connector',
  'connector.update': 'changed the connector',
  'connector.delete': 'deleted the connector',
  'connector.run.queue': 'asked for a read from',
  'publication.create': 'made the publication',
  'publication.update': 'changed the publication',
  'publication.delete': 'deleted the publication',
  'publication.run.queue': 'asked to send',
  'guest_link.create': 'shared a guest link to',
  'guest_link.revoke': 'revoked a guest link to',
  'guest_link.open': 'opened a guest link to',
  'invite.create': 'invited someone to',
  'invite.delete': 'withdrew an invite to',
  'view_as.start': 'viewed the hub as',
  'restricted.read': 'read the restricted area',
  'day.read_as': 'read the day of',
  'transcript.read_as': 'opened a transcript of',
  'said.read_as': 'read Teams messages of',
  'call.read_as': 'read a queue call of',
  'meeting.read_as': 'read a past meeting of',
  'sprout.settings.save': "changed Sprout's settings",
  'sprout.instructions.save': "changed Sprout's instructions",
  'sprout.persona.set': 'set a Sprout persona',
  'sprout.skill.save': 'saved a Sprout skill',
  'sprout.skill.retire': 'retired a Sprout skill',
  'sprout.retention.set': 'set how long Sprout keeps chats',
  'writing.settings': 'changed the writing rules',
  'time.settings': 'changed the time zone',
  'load.budgets': 'changed the load budgets',
  'status.publish': 'published a status',
  'icon.put': 'set an icon',
  'icon.delete': 'removed an icon',
  'auth.signin': 'signed in',
  'auth.signout': 'signed out',
  // What machines do, folded per source and hour.
  'source.run': 'read in',
  'publication.run': 'sent',
  'retention.run': 'cleared old rows',
  'insights.run': 'looked for insights',
};

/** The verb an act reads as. */
export const verbOf = (what: string): string => VERBS[what] ?? what.replace(/[._]/g, ' ');

/** An act's verb with the person and the things it kept named in it. */
export const saidOf = (a: { readonly what: string; readonly things?: string }, whom?: string): string => {
  const verb = verbOf(a.what);
  const named = whom ? verb.replace('someone', whom) : verb;
  return a.things ? named.replace('something', a.things) : named;
};

const KINDS: Readonly<Record<string, string>> = {
  workspace: 'Workspaces',
  document: 'Documents',
  decision: 'Records',
  record: 'Records',
  registry: 'Registries',
  grant: 'Access',
  team: 'Teams',
  user: 'People',
  person: 'People',
  words: 'Their own words',
  invite: 'Invites',
  token: 'Tokens',
  agent: 'Agents',
  secret: 'Secrets',
  connector: 'Connectors',
  connection: 'Connectors',
  source: 'Connectors',
  publication: 'Publications',
  standard: 'Standards',
  scopes: 'Areas',
  policy: 'Policies',
  sprout: 'Sprout',
  comment: 'Notes',
  folder: 'Folders',
  guest_link: 'Guest links',
  tool: 'Tools',
  reorganize: 'Reorganizations',
  ai: 'Model limits',
  auth: 'Sign in',
};

/** The kind an act belongs to, for the filter: the first part of its name. */
export const kindOf = (what: string): string => what.split('.')[0]!;

/** How a kind reads in the filter. */
export const kindWord = (kind: string): string => KINDS[kind] ?? `${kind.charAt(0).toUpperCase()}${kind.slice(1).replace(/_/g, ' ')}`;

/** Whose act a move is: somebody changed teams in the estate's directory, and their tools moved with them. */
export const DIRECTORY = 'directory';
/** The acts of the directory, a person's doing there though a worker writes them down. */
export const DIRECTORY_ACTS = ['tool.gain', 'tool.lose'] as const;

/** Acts a machine does on its own, whoever it is named for. */
export const MACHINE_ACTS = ['source.run', 'publication.run', 'retention.run', 'insights.run'] as const;
