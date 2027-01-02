/**
 * A space's Activity, at /w/:workspace/activity: what was saved, commented
 * on, published, and opened to someone in it, newest first, for anyone who
 * may open the space.
 */
import type { Activity } from './workspace-data.ts';
import { when } from './library.ts';

export interface SpaceActivityPage {
  readonly lines: readonly ActivityLine[];
}

const SAID: Readonly<Record<string, string>> = {
  'document.save': 'saved a new version of',
  'document.delete': 'deleted',
  'comment.create': 'wrote a note on',
  'comment.update': 'edited a note on',
  'comment.resolve': 'settled a note on',
  'comment.reopen': 'opened again a note on',
  'comment.delete': 'took back a note on',
  'reaction.add': 'reacted on',
  'reaction.remove': 'took back a reaction on',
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
  'workspace.desk': 'changed who works the service desk',
  'workspace.playbook': 'changed the Playbook',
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
