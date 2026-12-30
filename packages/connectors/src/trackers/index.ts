import type { TrackerReader } from './ticket.ts';
import { youtrackReader } from './youtrack.ts';
import { githubIssuesReader } from './github.ts';
import { jiraReader } from './jira.ts';

export * from './ticket.ts';
export * from './youtrack.ts';
export * from './github.ts';
export * from './jira.ts';
export * from './jira-setup.ts';
export * from './setup.ts';
export * from './uses.ts';
export * from './dashboards.ts';
export * from './jira-dashboards.ts';

/** Every tracker reader the import takes, by its id. */
export const TRACKER_READERS: Readonly<Record<string, TrackerReader>> = Object.fromEntries([youtrackReader, githubIssuesReader, jiraReader].map((r) => [r.id, r as TrackerReader]));
