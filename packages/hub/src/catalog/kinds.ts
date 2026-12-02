/**
 * The kinds Vantage offers the estate's catalog (VAN-3021): its own objects
 * under its prefix, in a section of its own name, titles plain. Each is
 * inventory the hub overwrites on every push, and each description says so
 * for the person and the agent who read it. A link to a thing outside
 * Vantage whose kind the estate names (a scope, a person) is a field, never
 * a relation, since the catalog's relation names one target kind.
 */

export type FieldType = 'string' | 'number' | 'boolean' | 'datetime' | 'enum' | 'url' | 'markdown' | 'user' | 'array';

export interface FieldDef {
  readonly type: FieldType;
  readonly title: string;
  readonly description?: string;
  readonly values?: readonly string[];
}

export interface RelationDef {
  readonly target: string;
  readonly many: boolean;
  readonly title: string;
  readonly inverseTitle: string;
}

export interface Blueprint {
  readonly id: string;
  readonly title: string;
  readonly group: string;
  readonly description: string;
  readonly fields: Readonly<Record<string, FieldDef>>;
  readonly relations: Readonly<Record<string, RelationDef>>;
}

/** The catalog section every Vantage kind is listed under. */
export const GROUP = 'Vantage';
/** The prefix of every kind Vantage offers. */
export const PREFIX = 'vantage_';

const url: FieldDef = { type: 'url', title: 'Open in Vantage' };
const scope: FieldDef = { type: 'string', title: 'Scope', description: "The scope of the organization's tree it serves, by its id." };
const inventory = (what: string): string => `Inventory: ${what} Vantage holds it and pushes it on every change, overwriting what was here; change it in Vantage.`;
const rel = (target: string, title: string, inverseTitle: string, many = false): RelationDef => ({ target: `${PREFIX}${target}`, many, title, inverseTitle });

export const BLUEPRINTS: readonly Blueprint[] = [
  {
    id: `${PREFIX}workspace`,
    title: 'Workspace',
    group: GROUP,
    description: inventory('a team workspace, which holds documents, decision records, and kinds of tracked work.'),
    fields: { slug: { type: 'string', title: 'Slug' }, scope, url },
    relations: {},
  },
  {
    id: `${PREFIX}document`,
    title: 'Document',
    group: GROUP,
    description: inventory('a document of diagrams and pages that describes a system.'),
    fields: { slug: { type: 'string', title: 'Slug' }, updated_at: { type: 'datetime', title: 'Updated' }, url },
    relations: { workspace: rel('workspace', 'Workspace', 'Documents') },
  },
  {
    id: `${PREFIX}term`,
    title: 'Term',
    group: GROUP,
    description: inventory("one of the estate's own words, defined at the scope it belongs to by its steward, on a glossary page (VAN-3099)."),
    fields: {
      definition: { type: 'markdown', title: 'Definition' },
      aliases: { type: 'array', title: 'Other names' },
      steward: { type: 'string', title: 'Steward', description: 'Who may change it, as the glossary names them.' },
      source: { type: 'string', title: 'Source', description: 'Where its meaning comes from: a record, a page, a link, or a person.' },
      status: { type: 'string', title: 'Status' },
      defined: { type: 'boolean', title: 'Defined', description: 'False while its meaning is not yet settled; its definition is then what is known.' },
      scope: { type: 'string', title: 'Scope', description: 'The scope it belongs to: a scope id, estate, or workspace:<slug>.' },
      url,
    },
    relations: { document: rel('document', 'Glossary', 'Terms') },
  },
  {
    id: `${PREFIX}registry`,
    title: 'Registry',
    group: GROUP,
    description: inventory('a registry of decision records under one prefix.'),
    fields: { prefix: { type: 'string', title: 'Prefix' }, url },
    relations: { workspace: rel('workspace', 'Workspace', 'Registries') },
  },
  {
    id: `${PREFIX}decision`,
    title: 'Decision',
    group: GROUP,
    description: inventory('a decision record: what was decided, by whom, and its status.'),
    fields: {
      status: { type: 'enum', title: 'Status', values: ['proposed', 'accepted', 'declined', 'deprecated', 'superseded'] },
      category: { type: 'number', title: 'Category' },
      decided: { type: 'string', title: 'Decided', description: 'The day it was decided.' },
      deciders: { type: 'array', title: 'Decided by' },
      owner: { type: 'string', title: 'Owner' },
      url,
    },
    relations: { registry: rel('registry', 'Registry', 'Decisions'), superseded_by: rel('decision', 'Superseded by', 'Supersedes') },
  },
  {
    id: `${PREFIX}standard`,
    title: 'Standard edition',
    group: GROUP,
    description: inventory("one edition of a scope's standard: the lines that bind it, published or waiting for its steward."),
    fields: {
      scope,
      version: { type: 'number', title: 'Edition' },
      state: { type: 'enum', title: 'State', values: ['published', 'pending', 'refused'] },
      steward: { type: 'user', title: 'Steward' },
      lines: { type: 'number', title: 'Lines' },
      published_at: { type: 'datetime', title: 'Published' },
      url,
    },
    relations: { builds_on: rel('standard', 'Builds on', 'Built on by', true) },
  },
  {
    id: `${PREFIX}standard_line`,
    title: 'Standard line',
    group: GROUP,
    description: inventory("one line of a scope's newest standard edition: a record's position and where it came from."),
    fields: { scope, area: { type: 'string', title: 'Area' }, from: { type: 'string', title: 'From scope' }, url },
    relations: { edition: rel('standard', 'Edition', 'Lines'), decision: rel('decision', 'Decision', 'Lines') },
  },
  {
    id: `${PREFIX}exception`,
    title: 'Exception',
    group: GROUP,
    description: inventory('an exception to a line of a standard: asked for, granted, revoked, or ended.'),
    fields: {
      scope,
      state: { type: 'enum', title: 'State', values: ['requested', 'incomplete', 'granted', 'revoked', 'ended'] },
      ends: { type: 'string', title: 'Ends', description: 'The last day it is in force.' },
      things: { type: 'array', title: 'Covers' },
      asked_by: { type: 'user', title: 'Asked by' },
      granted_by: { type: 'user', title: 'Granted by' },
      url,
    },
    relations: { line: rel('decision', 'Line', 'Exceptions') },
  },
  {
    id: `${PREFIX}conflict`,
    title: 'Conflict',
    group: GROUP,
    description: inventory('two lines of a standard that cannot both hold in a scope, and the ruling their stewards gave; or two records that cannot both hold, settled or dismissed by their rulers.'),
    fields: {
      scope,
      state: { type: 'enum', title: 'State', values: ['open', 'ruled', 'settled', 'dismissed'] },
      stewards: { type: 'array', title: 'Stewards' },
      ruling: { type: 'string', title: 'Ruling' },
      url,
    },
    relations: { lines: rel('decision', 'Lines', 'Conflicts', true) },
  },
  {
    id: `${PREFIX}kind`,
    title: 'Kind',
    group: GROUP,
    description: inventory('a kind of tracked item, such as a roadmap, a risk register, or a front door for requests.'),
    fields: {
      prefix: { type: 'string', title: 'Prefix' },
      base: { type: 'string', title: 'Builds on', description: 'The shipped kind its chain ends at: work-item, roadmap-item, milestone, goal, proposal, risk, request, or insight.' },
      stages: { type: 'array', title: 'Stages', description: 'Its lifecycle states in order, each as id (class).' },
      lifecycle: { type: 'markdown', title: 'Workflow', description: 'Every move its lifecycle draws: from, to, who may make it, and what it needs. An approval says who approves and whether a person may approve their own submission (VAN-2013).' },
      delivery_path: { type: 'markdown', title: 'Delivery path', description: 'Each stage reached by evidence and the evidence that puts an item there: a branch, a release tag, or a deployment to an environment (VAN-3059). Empty when the kind ships on a release.' },
      gates: { type: 'array', title: 'Gates', description: 'Each approval as stage: role, and whether self approval is allowed.' },
      url,
    },
    relations: { workspace: rel('workspace', 'Workspace', 'Kinds') },
  },
  {
    id: `${PREFIX}item`,
    title: 'Item',
    group: GROUP,
    description: inventory("one tracked item: its state, its labels, and the evidence that put it in its state, never a tool's content."),
    fields: {
      state: { type: 'string', title: 'State' },
      class: { type: 'enum', title: 'Class', values: ['not-started', 'in-progress', 'done', 'parked'] },
      scope,
      owner: { type: 'string', title: 'Owner', description: 'A person by email, or team:<slug>.' },
      holders: { type: 'array', title: 'Held by' },
      labels: { type: 'array', title: 'Labels', description: 'Each label as name=value.' },
      since_at: { type: 'datetime', title: 'In its state since', description: 'When its proof or a person moved it to its state.' },
      evidence: { type: 'array', title: 'Evidence', description: 'What carried its commits: each release, branch, and deployment, as kind name repository@commit when.' },
      url,
    },
    relations: { kind: rel('kind', 'Kind', 'Items'), parent: rel('item', 'Part of', 'Parts'), boxes: rel('document', 'Documents', 'Items', true), decisions: rel('decision', 'Decisions', 'Items', true) },
  },
  {
    id: `${PREFIX}delegation`,
    title: 'Delegation',
    group: GROUP,
    description: inventory('a standing delegation: a scope or a kind a person gave an agent to run, the acts it may take alone, and its end.'),
    fields: {
      scope,
      agent: { type: 'string', title: 'Agent' },
      granted_by: { type: 'user', title: 'Granted by' },
      policy: { type: 'array', title: 'Acts it may take alone' },
      ends: { type: 'string', title: 'Ends' },
      state: { type: 'enum', title: 'State', values: ['in force', 'revoked', 'ended'] },
      url,
    },
    relations: { kind: rel('kind', 'Kind', 'Delegations') },
  },
  {
    id: `${PREFIX}labor`,
    title: 'Labor cost',
    group: GROUP,
    description: inventory("a program's labor cost for one month, summed from the cost the organization's time system computed for the projects the program lists. It names no person and no rate (ORC-4012)."),
    fields: {
      scope,
      month: { type: 'string', title: 'Month', description: 'YYYY-MM' },
      amount: { type: 'number', title: 'Labor cost' },
      currency: { type: 'string', title: 'Currency' },
    },
    relations: {},
  },
];

/** The approval kinds Vantage writes into the estate's approvals kind: what a steward or an owner decides. */
export const APPROVAL_KINDS = ['vantage proposal', 'vantage exception', 'vantage conflict', 'vantage edition', 'vantage review'] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

/** What Vantage needs of the estate's approvals kind; an offer only adds what it lacks, so the estate's own words stay. */
export function approvalsBlueprint(id: string): Pick<Blueprint, 'id' | 'title' | 'fields'> {
  return {
    id,
    title: 'Approval',
    fields: {
      source: { type: 'enum', title: 'Decided in', values: ['vantage'] },
      kind: { type: 'enum', title: 'Kind', values: APPROVAL_KINDS },
      decision: { type: 'enum', title: 'Decision', values: ['pending', 'approved', 'declined', 'expired'] },
      reason: { type: 'markdown', title: 'Reason' },
      requested_by: { type: 'user', title: 'Requested by' },
      requested_at: { type: 'datetime', title: 'Requested at' },
      url: { type: 'url', title: 'Decide at' },
    },
  };
}

/**
 * A person's work in Vantage (VAN-3088): their load, one per person who owns
 * open work. It relates to the estate's own kind for people, when the push
 * setting names one, so the estate's relation rule links it by email and
 * the estate's access rule opens it only to the person and their manager.
 */
export function personBlueprint(people?: string): Blueprint {
  return {
    id: `${PREFIX}person`,
    title: 'Person',
    group: GROUP,
    description: inventory("one person's work in Vantage: the open items they own, how many are mirrored from another tracker, and the pace they finish at. Show it only to the person and the person they report to."),
    fields: {
      email: { type: 'string', title: 'Email', description: 'The address Vantage knows them by, in lowercase; the relation rule to the estate\'s people matches on it.' },
      open: { type: 'number', title: 'Open items', description: 'Open work items they own, in every workspace in service.' },
      mirrored: { type: 'number', title: 'Mirrored', description: 'Of their open items, how many are in workspaces mirrored from another tracker.' },
      per_week: { type: 'number', title: 'Finished a week', description: 'Work items they finished a week over the window, on the day each finished; a mirrored ticket on the day its tracker closed it.' },
      weeks_of_work: { type: 'number', title: 'Weeks of work', description: 'Open items over their weekly pace; empty when they finished none in the window.' },
      over: { type: 'boolean', title: 'Over capacity', description: 'More than eight open items and more than eight weeks of work, or none finished in the window.' },
      window_weeks: { type: 'number', title: 'Window, weeks' },
    },
    relations: people ? { person: { target: people, many: false, title: 'Person', inverseTitle: 'Work in Vantage' } } : {},
  };
}
