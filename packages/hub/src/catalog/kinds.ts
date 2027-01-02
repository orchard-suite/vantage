/**
 * The kinds Vantage offers the estate's catalog (VAN-3021): its own objects
 * under its prefix, in a section of its own name, titles plain. Each is
 * inventory the hub overwrites on every push, and each description says so
 * for the person and the agent who read it. A link to a thing outside
 * Vantage whose kind the estate names (a scope, a person) is a field, since
 * the catalog's relation names one target kind. Where the push names the
 * estate's kind for people, a relation to it sits beside the field, and the
 * estate's relation rule fills it from the field (`offered`).
 */
import { GROUP, PREFIX, USD, inventory, rel, scope, url, type Blueprint, type RelationDef } from './kinds-base.ts';
import { HUB_BLUEPRINTS } from './kinds-hub.ts';

export { GROUP, PREFIX, type Blueprint, type FieldDef, type FieldType, type RelationDef } from './kinds-base.ts';

export const BLUEPRINTS: readonly Blueprint[] = [
  {
    id: `${PREFIX}workspace`,
    title: 'Workspace',
    group: GROUP,
    description: inventory("a space, which holds documents, decision records, and kinds of tracked work. A personal space is listed with its owner and the jobs installed in it, never what it holds."),
    fields: {
      slug: { type: 'string', title: 'Slug' },
      kind: { type: 'enum', title: 'Kind', values: ['team', 'personal'] },
      scope,
      owner: { type: 'user', title: 'Owner', description: 'The person who owns it, by email; the relation rule to the estate\'s people matches on it.' },
      level: { type: 'enum', title: 'Level', values: ['general', 'internal', 'restricted'], description: 'Who may see what it holds.' },
      members: { type: 'array', title: 'Members', description: "Who may open it, by email: its owner, each person granted it, and each person of a team or the organization granted it. Sent only once the estate's catalog keeps spaces to their members (ORC-1001 point 4); the relation rule to the estate's people matches on it." },
      documents: { type: 'number', title: 'Documents', description: 'A team space: its documents of every form, kinds of work aside.' },
      diagrams: { type: 'number', title: 'Diagrams', description: 'A team space: the picture views across its diagram documents.' },
      pages: { type: 'number', title: 'Pages', description: 'A team space: the pages across its page documents.' },
      records: { type: 'number', title: 'Decision records', description: 'A team space: the decision records in its registries.' },
      items: { type: 'number', title: 'Work items', description: 'A team space: its work items, open and closed.' },
      files: { type: 'number', title: 'Files', description: 'A team space: the files attached to its work items and documents.' },
      storage_bytes: { type: 'number', title: 'Storage, bytes', description: "A team space: what it stores, every kept version of its documents, its work items' text, and the files attached to its work items." },
      conversations: { type: 'number', title: 'Sprout conversations', description: 'A team space: the Sprout conversations that asked from it.' },
      changed_at: { type: 'datetime', title: 'Changed', description: 'A team space: when a document in it was last saved or a work item of it last changed. Read on each push, and each push is at least daily.' },
      no_mover: { type: 'number', title: 'Moved by nobody', description: 'A team space: its open items that nobody moves next, a fault each (ORC-4026).' },
      faults: { type: 'array', title: 'Faults', description: 'A team space: its open items nobody moves, counted by fault, as fault=count: orphan (shipped, and nothing says what is left) and unowned (waits on an owner it has none of).' },
      url,
    },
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
    id: `${PREFIX}guide_page`,
    title: 'Guide page',
    group: GROUP,
    description: inventory("a page of a program's guide (VAN-5098), which teaches its features from the basics to every detail."),
    fields: {
      guide: { type: 'string', title: 'Guide' },
      program: { type: 'string', title: 'Program', description: 'The program the guide explains, by its key.' },
      line: { type: 'string', title: 'In a line' },
      chapter: { type: 'number', title: 'Page number', description: 'Its place in the guide.' },
      url,
    },
    relations: { document: rel('document', 'Document', 'Guide pages') },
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
    fields: { scope, area: { type: 'string', title: 'Area' }, from: { type: 'string', title: 'From scope' }, topic: { type: 'string', title: 'Topic' }, url },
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
      rules: { type: 'array', title: 'Rules', description: "The rules it bends, of its line's checked by; none is every rule." },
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
      address: { type: 'string', title: 'Address', description: 'Its space and its name there, as shop/work.' },
      base: { type: 'string', title: 'Builds on', description: 'The shipped kind its chain ends at: work-item, roadmap-item, milestone, goal, proposal, risk, request, or insight.' },
      stages: { type: 'array', title: 'Stages', description: 'Its lifecycle states in order, each as id (class).' },
      lifecycle: { type: 'markdown', title: 'Workflow', description: 'Every move its lifecycle draws: from, to, who may make it, and what it needs. An approval says who approves and whether a person may approve their own submission (VAN-2031).' },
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
      mover: { type: 'enum', title: 'Moves next', values: ['run', 'machine', 'person', 'queue', 'nobody'], description: "Who moves an open item next (ORC-4026): a run, a person's machine, a person, or a queue; nobody is a fault." },
      mover_id: { type: 'string', title: 'Mover', description: 'Which one: a run by its id, a person or the person whose machine by email, a queue as hub, desk (the service desk of its space), agents:<email> (the agents acting for that person), or team:<slug>; for nobody, its fault.' },
      mover_since_at: { type: 'datetime', title: 'Moves next since', description: 'When the mover took it.' },
      type: { type: 'string', title: 'Type', description: 'What the piece of work is, from its type label: story, bug, task, or a word its kind names (VAN-3211).' },
      stage: { type: 'enum', title: 'Stage', values: ['backlog', 'planned', 'building', 'shipped', 'dropped'], description: 'Where it stands on its way to shipped (VAN-3211): in the backlog, in a plan, building, shipped, or dropped. A feature counts its open work from it.' },
      url,
    },
    relations: { kind: rel('kind', 'Kind', 'Items'), parent: rel('item', 'Part of', 'Parts'), epic: rel('item', 'Epic', 'Work in it', false), boxes: rel('document', 'Documents', 'Items', true), decisions: rel('decision', 'Decisions', 'Items', true), toward: rel('item', 'Toward milestones', 'Work toward it', true), goals: rel('goal', 'Toward goals', 'Work toward it', true) },
  },
  {
    id: `${PREFIX}goal`,
    title: 'Goal',
    group: GROUP,
    description: inventory("one goal (VAN-3160): its period, its measure, its progress in two parts, how sure its owner is, the goals it is part of, and the catalog things it is about. Never its notes, its pace, or its owner's words."),
    fields: {
      state: { type: 'string', title: 'State' },
      class: { type: 'enum', title: 'Class', values: ['not-started', 'in-progress', 'done', 'parked'] },
      scope: { type: 'string', title: 'Scope', description: "The scope it serves: its own, else its space's owner scope (VAN-3017)." },
      program: { type: 'string', title: 'Program', description: "Its space's program, by its scope id." },
      owner: { type: 'string', title: 'Owner', description: 'A person by email, or team:<slug>.' },
      since_at: { type: 'datetime', title: 'In its state since' },
      start: { type: 'string', title: 'Starts', description: 'The first day of its period, YYYY-MM-DD.' },
      end: { type: 'string', title: 'Ends', description: 'The last day of its period, YYYY-MM-DD.' },
      baseline: { type: 'number', title: 'Baseline' },
      target: { type: 'number', title: 'Target' },
      current: { type: 'number', title: 'Current', description: 'The value its measure stands at.' },
      unit: { type: 'string', title: 'Unit' },
      measure: { type: 'enum', title: 'Measured', values: ['manual', 'source'], description: 'By hand, or read from a source.' },
      measures: { type: 'string', title: 'Measures', description: 'The catalog thing its source measure reads, as kind:key.' },
      progress: { type: 'number', title: 'Progress', description: 'Its two parts added, 0 to 1, held at its target (VAN-3105).' },
      attributed: { type: 'number', title: 'Attributed', description: 'What the record supports, 0 to 1: its measure, the work toward it, or its children by share.' },
      attested: { type: 'number', title: 'Attested', description: 'What its owner vouches for on top, 0 to 1.' },
      confidence: { type: 'enum', title: 'Confidence', values: ['high', 'medium', 'low'], description: 'How sure its owner is of it, as they last said.' },
      confidence_at: { type: 'string', title: 'Confidence set', description: 'When its owner last said it.' },
      share: { type: 'number', title: 'Share', description: 'Its share of the first goal it is part of, 0 to 100; its shares of other parents stay in Vantage.' },
      about: { type: 'array', title: 'About', description: 'Each catalog thing it is about, as kind:key; the estate relates the kinds it wants with a relation rule on it.' },
      url,
    },
    relations: { kind: rel('kind', 'Kind', 'Goals'), workspace: rel('workspace', 'Workspace', 'Goals'), parents: rel('goal', 'Part of', 'Parts', true) },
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
    id: `${PREFIX}agent`,
    title: 'Agent',
    group: GROUP,
    description: inventory('a named agent that signs in to Vantage, the person it answers to, and the agent template it runs, where it runs one.'),
    fields: {
      person: { type: 'user', title: 'Answers to', description: "The person it acts for, by email; the relation rule to the estate's people matches on it." },
      client: { type: 'string', title: 'Client' },
      host: { type: 'string', title: 'Host' },
      template: { type: 'string', title: 'Agent template', description: "The key of the agent_template it runs, where a job of that template is installed; the relation rule to the runtime's templates matches on it." },
      url,
    },
    relations: {},
  },
  {
    id: `${PREFIX}routine`,
    title: 'Delegation job',
    group: GROUP,
    description: inventory('a delegation job: a standing delegation with a trigger, which the hub fires to its agent\'s runtime.'),
    fields: {
      number: { type: 'number', title: 'Number' },
      on: { type: 'enum', title: 'Fires on', values: ['moved', 'delegated', 'event', 'schedule'] },
      trigger: { type: 'string', title: 'Trigger', description: 'What fires it, in words: a move into a state, a delegation, item events, or a schedule.' },
      handout: { type: 'string', title: 'Hands out' },
      state: { type: 'enum', title: 'State', values: ['on', 'paused', 'ended'] },
      made_by: { type: 'user', title: 'Made by' },
      url,
    },
    relations: { delegation: rel('delegation', 'Delegation', 'Delegation jobs'), kind: rel('kind', 'Kind', 'Delegation jobs') },
  },
  {
    id: `${PREFIX}install`,
    title: 'Job install',
    group: GROUP,
    description: inventory("one agent template installed in one space (VAN-3106), as a job or as a live template's tools for Sprout (ORC-0063): its mode, its settings, who installed it, the people it serves, and who turned it on."),
    fields: {
      template: { type: 'string', title: 'Agent template', description: "The key of the runtime's agent_template it runs; the relation rule to the runtime's templates matches on it." },
      mode: { type: 'enum', title: 'Mode', values: ['workspace', 'personal', 'live'] },
      acts: { type: 'enum', title: 'Acts', values: ['suggest', 'do'] },
      model: { type: 'string', title: 'Model', description: "The model it runs on, by the key of the estate's model entry; empty runs the template's own." },
      budget: { type: 'number', title: 'Budget, USD', description: 'What its runs may spend in its window (budget_per); empty for none of its own.' },
      budget_per: { type: 'string', title: 'Budget window', description: 'The rolling window its budget holds over, as 7d or 36h (VAN-3119).' },
      guidance: { type: 'markdown', title: 'Guidance' },
      trigger: { type: 'string', title: 'Fires on', description: 'A journal day, item events, or a schedule, in words.' },
      on: { type: 'boolean', title: 'On', description: 'A space job: whether it is on. A personal job: whether it is on for anyone.' },
      installed_by: { type: 'user', title: 'Installed by' },
      people: { type: 'array', title: 'Serves', description: 'A personal job: the people it names, by email.' },
      on_for: { type: 'array', title: 'On for', description: 'A personal job: the people it is on for, by email.' },
      turned_on_by: { type: 'array', title: 'Turned on by', description: 'Who turned it on, by email: the owner for a space job, each person or an admin for them for a personal one.' },
      url,
    },
    relations: { workspace: rel('workspace', 'Workspace', 'Job installs'), request: rel('item', 'Request', 'Job installs') },
  },
  {
    id: `${PREFIX}connector`,
    title: 'Connector',
    group: GROUP,
    description: inventory('a source a space reads to keep its documents true: the system it reads, how often, and whether an admin let it run.'),
    fields: {
      slug: { type: 'string', title: 'Slug' },
      system: { type: 'string', title: 'Reads', description: 'The kind of system it reads, such as orrery, azure, or kubernetes.' },
      schedule: { type: 'string', title: 'Schedule' },
      enabled: { type: 'boolean', title: 'Enabled' },
      approval: { type: 'enum', title: 'Approval', values: ['pending', 'approved', 'stopped'] },
      url,
    },
    relations: { workspace: rel('workspace', 'Workspace', 'Connectors') },
  },
  {
    id: `${PREFIX}publication`,
    title: 'Publication',
    group: GROUP,
    description: inventory('a document published where people read it: the system it writes to, in which formats, and when.'),
    fields: {
      system: { type: 'string', title: 'Writes to', description: 'The kind of publish target, such as sharepoint, confluence, or git.' },
      formats: { type: 'array', title: 'Formats' },
      on: { type: 'string', title: 'Publishes on' },
      audience: { type: 'string', title: 'Audience' },
      enabled: { type: 'boolean', title: 'Enabled' },
      approval: { type: 'string', title: 'Approval' },
      url,
    },
    relations: { workspace: rel('workspace', 'Workspace', 'Publications'), document: rel('document', 'Document', 'Publications') },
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
  {
    id: `${PREFIX}sprout_use`,
    title: 'Sprout use',
    group: GROUP,
    description: inventory("Sprout's use on one day, the hub's own, for one person, space, model, skill, or tool (ORC-0071 point 12): its turns, tool calls, tokens, cache, cost, what the cache saved, how long messages waited, and turns cut short. A skill counts only its uses, and a tool only its calls and the ones that failed. Counted from what each turn kept; no count reads a conversation. Only whole days, the last 90."),
    fields: {
      day: { type: 'string', title: 'Day', description: "YYYY-MM-DD, in the hub's time zone" },
      day_start: { type: 'datetime', title: 'Day starts', description: "The day's first moment in the hub's time zone, for a query that keeps the last days" },
      by: { type: 'enum', title: 'Counted by', values: ['person', 'workspace', 'model', 'skill', 'tool'] },
      name: { type: 'string', title: 'Name', description: "The person's email, the space's slug, the model's id, the skill's plugin:name, or the tool's name" },
      turns: { type: 'number', title: 'Turns' },
      tool_calls: { type: 'number', title: 'Tool calls' },
      tool_errors: { type: 'number', title: 'Tool calls failed' },
      input_tokens: { type: 'number', title: 'Tokens in', description: 'Fresh input, outside the cache' },
      output_tokens: { type: 'number', title: 'Tokens out' },
      cache_read_tokens: { type: 'number', title: 'Cache reads', description: 'Input read from the cache, billed at a tenth or so' },
      cache_write_tokens: { type: 'number', title: 'Cache writes' },
      cost_usd: { type: 'number', title: 'Cost, US dollars', format: USD },
      cost_per_turn_usd: { type: 'number', title: 'Cost a turn, US dollars', description: 'The cost over the turns, for a row that counts turns' },
      cache_saved_usd: { type: 'number', title: 'Cache saved, US dollars', description: "What reading the cache saved over fresh input, less what writing it cost over fresh input, at the hub's prices", format: USD },
      wait_seconds: { type: 'number', title: 'Wait, average seconds', description: 'How long a message waited for its turn to start, on average' },
      wait_seconds_max: { type: 'number', title: 'Wait, longest seconds' },
      cut_short: { type: 'number', title: 'Turns cut short', description: 'Turns a step or cost limit ended before they finished' },
      failed: { type: 'number', title: 'Turns failed' },
      stopped: { type: 'number', title: 'Turns stopped', description: 'Turns the person stopped' },
      uses: { type: 'number', title: 'Skill uses', description: 'For a skill: the times a turn used it' },
    },
    relations: {},
  },
  ...HUB_BLUEPRINTS,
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
      open: { type: 'number', title: 'Open items', description: 'Open work items they own, in every space in service.' },
      mirrored: { type: 'number', title: 'Mirrored', description: 'Of their open items, how many are in spaces mirrored from another tracker.' },
      per_week: { type: 'number', title: 'Finished a week', description: 'Work items they finished a week over the window, on the day each finished; a mirrored ticket on the day its tracker closed it.' },
      weeks_of_work: { type: 'number', title: 'Weeks of work', description: 'Open items over their weekly pace; empty when they finished none in the window.' },
      over: { type: 'boolean', title: 'Over capacity', description: 'More than eight open items and more than eight weeks of work, or none finished in the window.' },
      window_weeks: { type: 'number', title: 'Window, weeks' },
    },
    relations: people ? { person: { target: people, many: false, title: 'Person', inverseTitle: 'Work in Vantage' } } : {},
  };
}

/** Each kind's links to the estate's people, by relation: the field its relation rule matches on, and how the link reads. */
export const PEOPLE_LINKS: Readonly<Record<string, Readonly<Record<string, { readonly field: string; readonly many: boolean; readonly title: string; readonly inverseTitle: string }>>>> = {
  [`${PREFIX}workspace`]: { members: { field: 'members', many: true, title: 'Members', inverseTitle: 'Vantage spaces' } },
  [`${PREFIX}team`]: { members: { field: 'members', many: true, title: 'Members', inverseTitle: 'Vantage teams' } },
  [`${PREFIX}agent`]: { owner: { field: 'person', many: false, title: 'Answers to', inverseTitle: 'Vantage agents' } },
  [`${PREFIX}run`]: { owner: { field: 'person', many: false, title: 'For', inverseTitle: 'Vantage runs' } },
  [`${PREFIX}token`]: { owner: { field: 'person', many: false, title: 'Owner', inverseTitle: 'Vantage tokens' } },
  [`${PREFIX}listener`]: { owner: { field: 'person', many: false, title: 'Owner', inverseTitle: 'Vantage listening machines' } },
  [`${PREFIX}saved_query`]: { owner: { field: 'person', many: false, title: 'Owner', inverseTitle: 'Vantage saved queries' } },
  [`${PREFIX}guest_link`]: { owner: { field: 'person', many: false, title: 'Made by', inverseTitle: 'Vantage guest links' } },
};

/** The estate's kinds for a feature and a domain, when the push relates each item to the ones its labels name (VAN-3211). */
export interface FeatureKinds {
  readonly feature: string;
  readonly domain: string;
}

/**
 * The kinds a push offers: every kind, each with its links to the estate's
 * people when the push names the kind for them, each item's links to the
 * features and the domain it names when the push names those kinds, and
 * each person's load.
 */
export function offered(people?: string, features?: FeatureKinds): Blueprint[] {
  const linked = (b: Blueprint): Blueprint => {
    const links = PEOPLE_LINKS[b.id];
    const extra: Record<string, RelationDef> = people && links ? Object.fromEntries(Object.entries(links).map(([name, l]) => [name, { target: people, many: l.many, title: l.title, inverseTitle: l.inverseTitle }])) : {};
    if (features && b.id === `${PREFIX}item`) Object.assign(extra, { features: { target: features.feature, many: true, title: 'Features', inverseTitle: 'Work in Vantage' }, domains: { target: features.domain, many: true, title: 'Domains', inverseTitle: 'Work in Vantage' } });
    if (features && b.id === `${PREFIX}guide_page`) Object.assign(extra, { features: { target: features.feature, many: true, title: 'Explains', inverseTitle: 'Guide' } });
    return Object.keys(extra).length ? { ...b, relations: { ...b.relations, ...extra } } : b;
  };
  return [...BLUEPRINTS.map(linked), personBlueprint(people)];
}
