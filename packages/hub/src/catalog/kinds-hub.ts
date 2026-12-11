/**
 * The kinds Vantage offers the catalog for what the hub holds around its
 * workspaces (ORC-1001): its runs, teams, listening machines, tokens, saved
 * queries, guest links, bundles, status editions, mirrors, and the scopes it
 * keeps itself. Each carries counts, states, and links, never content, and
 * never a token's value.
 */
import { GROUP, PREFIX, inventory, rel, scope, url, type Blueprint, type FieldDef } from './kinds-base.ts';

const person = (title: string): FieldDef => ({ type: 'user', title, description: "By email; the relation rule to the estate's people matches on it." });

export const HUB_BLUEPRINTS: readonly Blueprint[] = [
  {
    id: `${PREFIX}run`,
    title: 'Run',
    group: GROUP,
    description: inventory('one working session of one agent the hub tracks, wherever it ran: what it was handed, its agent, the machine it sat on, its state, how it ended, and the work items it worked. What it was handed is named only when it worked a team workspace\'s items.'),
    fields: {
      person: person('For'),
      agent: { type: 'string', title: 'Agent' },
      handed: { type: 'string', title: 'Handed', description: "The hand-out's name, or its first line." },
      machine: { type: 'string', title: 'Machine', description: 'The machine it sat on, as its bridge said.' },
      app: { type: 'string', title: 'App', description: 'The app it ran in, as its bridge said.' },
      state: { type: 'enum', title: 'State', values: ['live', 'ended'] },
      ended: { type: 'string', title: 'How it ended', description: 'Such as exited or lost; empty while live.' },
      events: { type: 'number', title: 'Events', description: 'How many item events it made.' },
      started_at: { type: 'datetime', title: 'Started' },
      ended_at: { type: 'datetime', title: 'Ended' },
      url,
    },
    relations: { items: rel('item', 'Worked', 'Runs', true) },
  },
  {
    id: `${PREFIX}team`,
    title: 'Team',
    group: GROUP,
    description: inventory('a team the hub grants workspaces to, and its people.'),
    fields: {
      slug: { type: 'string', title: 'Slug' },
      group: { type: 'string', title: 'Directory group', description: 'The directory group it follows, where it follows one.' },
      members: { type: 'array', title: 'Members', description: "Its people, by email. Sent only once the estate's catalog keeps teams to their members; the relation rule to the estate's people matches on it." },
      size: { type: 'number', title: 'People' },
      url,
    },
    relations: {},
  },
  {
    id: `${PREFIX}listener`,
    title: 'Listening machine',
    group: GROUP,
    description: inventory("a person's machine that listens for the hub to resume its sessions: the apps it can resume, and when it was last heard."),
    fields: {
      person: person('Owner'),
      machine: { type: 'string', title: 'Machine' },
      apps: { type: 'array', title: 'Apps it resumes' },
      started_at: { type: 'datetime', title: 'Listening since' },
      seen_day: { type: 'string', title: 'Last heard', description: 'The day it was last heard, YYYY-MM-DD in UTC.' },
      url,
    },
    relations: {},
  },
  {
    id: `${PREFIX}token`,
    title: 'Token',
    group: GROUP,
    description: inventory('a token that signs in to Vantage, by its name and owner, never its value: its kind, and when it ends or was last used.'),
    fields: {
      person: person('Owner'),
      kind: { type: 'string', title: 'Kind', description: 'personal, or automation for a machine.' },
      agent: { type: 'string', title: 'Agent', description: 'The agent it signs in as, where it signs in as one.' },
      expires_at: { type: 'datetime', title: 'Expires' },
      used_day: { type: 'string', title: 'Last used', description: 'The day it was last used, YYYY-MM-DD in UTC.' },
      created_at: { type: 'datetime', title: 'Made' },
      url,
    },
    relations: {},
  },
  {
    id: `${PREFIX}saved_query`,
    title: 'Saved query',
    group: GROUP,
    description: inventory("a person's saved query of work, by its name, never its text."),
    fields: { person: person('Owner'), slug: { type: 'string', title: 'Slug' }, updated_at: { type: 'datetime', title: 'Updated' }, url },
    relations: { workspace: rel('workspace', 'Workspace', 'Saved queries') },
  },
  {
    id: `${PREFIX}guest_link`,
    title: 'Guest link',
    group: GROUP,
    description: inventory('a link that opens one view of a document to someone without a sign-in: who made it, when it ends, and how often it was opened.'),
    fields: {
      person: person('Made by'),
      view: { type: 'string', title: 'View' },
      passcode: { type: 'boolean', title: 'Needs a passcode' },
      state: { type: 'enum', title: 'State', values: ['open', 'expired', 'revoked'] },
      expires_at: { type: 'datetime', title: 'Expires' },
      opens: { type: 'number', title: 'Opened' },
      created_at: { type: 'datetime', title: 'Made' },
    },
    relations: { document: rel('document', 'Document', 'Guest links') },
  },
  {
    id: `${PREFIX}bundle`,
    title: 'Bundle',
    group: GROUP,
    description: inventory('a bundle: documents and records gathered from several workspaces for one audience, and its stewards.'),
    fields: {
      slug: { type: 'string', title: 'Slug' },
      stewards: { type: 'array', title: 'Stewards' },
      listed: { type: 'boolean', title: 'Listed' },
      things: { type: 'number', title: 'Things in it' },
      updated_at: { type: 'datetime', title: 'Updated' },
      url,
    },
    relations: { workspaces: rel('workspace', 'Draws from', 'Bundles', true) },
  },
  {
    id: `${PREFIX}status`,
    title: 'Status edition',
    group: GROUP,
    description: inventory("one edition of a scope's status: the weeks it covers, and whether it is drafted or published. Never its words."),
    fields: {
      scope,
      number: { type: 'number', title: 'Edition' },
      state: { type: 'string', title: 'State' },
      since: { type: 'datetime', title: 'Covers from' },
      until: { type: 'datetime', title: 'Covers to' },
      owner: { type: 'user', title: 'Owner' },
      published_at: { type: 'datetime', title: 'Published' },
      url,
    },
    relations: {},
  },
  {
    id: `${PREFIX}mirror`,
    title: 'Mirror',
    group: GROUP,
    description: inventory('a workspace that mirrors another tracker: the tracker, its site and project, and whether it still runs or was cut over.'),
    fields: {
      tracker: { type: 'string', title: 'Tracker' },
      site: { type: 'string', title: 'Site' },
      project: { type: 'string', title: 'Project' },
      state: { type: 'enum', title: 'State', values: ['live', 'paused', 'cut over'] },
      started_by: { type: 'user', title: 'Started by' },
      started_at: { type: 'datetime', title: 'Started' },
      cut_at: { type: 'datetime', title: 'Cut over' },
    },
    relations: { workspace: rel('workspace', 'Workspace', 'Mirror') },
  },
  {
    id: `${PREFIX}scope`,
    title: 'Scope',
    group: GROUP,
    description: inventory("a scope of the organization's tree that the hub keeps itself; a scope read from the catalog is the catalog's own, and is not sent back."),
    fields: {
      scope,
      kind: { type: 'string', title: 'Kind', description: 'Such as program, team, or organization.' },
      parent: { type: 'string', title: 'Under', description: 'The scope it sits under, by its id.' },
      steward: { type: 'string', title: 'Steward' },
      url,
    },
    relations: {},
  },
];
