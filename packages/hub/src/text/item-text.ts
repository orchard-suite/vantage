/**
 * An item's text form (VAN-5002, VAN-3005): a short header of its
 * fields, then its Markdown body when the hub keeps it. Reading an item and
 * writing the same text back changes nothing. A write changes the title,
 * the labels, the parent, the owner, the scope, and the body; the state,
 * the holders, the delegation, and the links are actions, so a write that changes them is refused with the
 * action that does.
 */
import { matchLine } from '../jobs/answers.ts';
import { askedLanes } from '../tracking/request-status.ts';
import { sharesInOrder, type Shares } from '../tracking/shares.ts';
import { spentLines } from '../tracking/team-shares.ts';
import { stringify } from 'yaml';
import { parseHeader } from './header.ts';
import { badRequest } from '../http.ts';
import type { Card } from '../tracking/read.ts';
import { talkingText } from '../tracking/item-turn.ts';
import type { KindLabel } from '@vantage/model';
import type { LabelValue } from '../tracking/state.ts';
import { TAGS_TOPIC } from '../tracking/tags.ts';
import { templateComments, templateTags } from '../tracking/label-guide.ts';
import type { SpaceTag } from '../tracking/tags.ts';
import { spanText } from '../tracking/dates.ts';
import { dueText } from '../tracking/due.ts';
import { lookText } from '../tracking/look-shape.ts';
import { targetsLine } from '../tracking/request-queue.ts';
import { rollupText } from '../tracking/milestone.ts';
import { goalText } from '../tracking/goal.ts';
import { proposalSummary } from '../tracking/proposal.ts';
import { movedLines } from '../tracking/footing-read.ts';
import { planLine } from '../tracking/plan-ready.ts';
import { planPlaceLine, carriedText } from '../tracking/plans.ts';
import { marksOf, type Marks } from '../tracking/footing.ts';
import { relatedFields } from './item-related.ts';
import { moneyLine } from '../money/outcome.ts';
import { codeLine } from '../tracking/proof-reach.ts';

export interface ItemFields {
  readonly title: string | undefined;
  readonly labels: Readonly<Record<string, LabelValue>>;
  /** Its tags (VAN-3219); an absent field is none. */
  readonly tags: readonly string[];
  /** The share of it each team is given, in percent by scope (VAN-3050); an absent field is none. */
  readonly shares: Shares;
  readonly parent: string | undefined;
  /** The plan it is in, by key or name (VAN-3211); `none` and an absent field leave it in the backlog. */
  readonly plan: string | undefined;
  /** Who answers for it, and the scope it serves; `none` and an absent field leave it with none. */
  readonly owner: string | undefined;
  readonly scope: string | undefined;
  /** For a request (VAN-3155): kept to its asker and the team, or open to everyone who may file in its space. */
  readonly private?: boolean;
  /** Write only, on a new request: the email of the person it is filed for. */
  readonly for?: string;
  readonly body: string;
  /** Write only: the writer's mark on each approved item a new body would make stale (VAN-3111). */
  readonly touches?: Marks | undefined;
  /** The fields a write may not change, as the text gave them, to compare with the item. */
  readonly fixed: Readonly<Record<string, unknown>>;
}

/** A mirrored item's fields (VAN-3076), as the text names them. */
const READ_ONLY = 'read only in Vantage';
/** Why an item's horizon is what it is: the plan that holds it or its work (VAN-3211). */
const HORIZON_WHY: Readonly<Record<string, string>> = { now: 'in a running plan', next: 'in a draft plan', later: 'in no plan' };
const EDIT_AT = 'edit at';
const CAME_FROM = 'came from';
const ASKER_STANDS = 'asker stands';
const CAME_IN = 'came in';
const LANE = 'lane';
const ASKED_LANES = 'asked by group';
const ALSO_ASKED = 'also asked';
const FILED_BY = 'filed by';
const UNMET = 'asker account';
const JOBS = 'jobs that do it';
const TARGETS = 'targets';
const PLAY = 'what we do when';
const LOOK = 'needs a look';
const ASKED_FOR = 'asked for by';

/** The fields that are actions or the hub's own, and the call that changes each. */
const FIXED: Readonly<Record<string, string>> = {
  item: 'an item keeps its key',
  url: "an item's page is the hub's, at its key",
  kind: 'an item keeps its kind',
  state: 'a state changes by a move: vantage_item {"actions":[{"item":"<key>","move":"<state>"}]}',
  asker: 'the person who asked is who made the item',
  reporter: 'the reporter is who made the item',
  [ASKED_FOR]: 'read from the requests this work answers (VAN-3211): a request joins it when its accept names this item as its work',
  [ASKER_STANDS]: "how a request's asker stands in its space is read from its members and filers (VAN-2027); its owner changes them on the Members page",
  [CAME_IN]: 'how it was filed is kept on its filing event (VAN-5039), and nothing changes it',
  [ASKED_LANES]: "how many asked, by group, is counted from the askers of the requests it came from each time it is read (VAN-3155)",
  [ALSO_ASKED]: 'who else asked is added on the request: vantage_item {"actions":[{"item":"<key>","join":"<email>"}]}, or join: true for your person (VAN-3155)',
  [FILED_BY]: 'who filed it for its asker is kept on its filing event (VAN-3155), and nothing changes it',
  [UNMET]: 'an asker known by their address alone is known here once they sign in (VAN-3155)',
  [LANE]: "the group of askers a request is in, or its work took from it, is worked out from the space's lanes each time it is read (VAN-3155); its space's owner changes the lanes in its settings",
  [TARGETS]: "targets are the hub's, worked out from the request's lane and its history each time it is read (VAN-3155); an answer the asker reads or a move they are told of meets one",
  [PLAY]: "its desk's steps for what this is come from the space's Playbook, playbook/<space>; a person ticks one on the ticket, or POST /api/v1/service-desk/step",
  [LOOK]: 'what the type asks and nobody has filled is read from the labels each time (VAN-3163); set one in labels, and the line goes when none is blank',
  contact: "a customer's contact details are its tracker's, which its mirror keeps (VAN-3155)",
  holders: 'holders change by hold and release: vantage_item {"actions":[{"item":"<key>","hold":"me"}]}',
  delegated: 'the owner delegates it: vantage_item {"actions":[{"item":"<key>","delegate":true}]}',
  watchers: 'a person watches for themselves: vantage_item {"actions":[{"item":"<key>","watch":true}]}',
  ref: "the owner's key is set when the owner puts the item",
  source: 'where a tracker mirror got it (VAN-3076): the hub keeps it as provenance, also after cutover',
  [READ_ONLY]: 'a live mirror is changed only in its tracker (VAN-3076); change it at its edit at link',
  [EDIT_AT]: "the tracker's own link to change a mirrored item; its space's owner cuts the mirror over to change it here",
  [CAME_FROM]: 'the ticket a cut-over mirror got it from (VAN-3076), kept as provenance',
  revision: 'a revision comes with the owner\'s put or with a move that pins one',
  counts: 'notes, files, links, and events are counted by the hub',
  files: 'a file is attached or removed by action: vantage_item {"actions":[{"item":"<key>","attach":{"file":"/path/board.png","caption":"what it shows"}}]}; the body embeds one by its name: ![words](board.png)',
  view: "which view of a request you read is the hub's (guide#who-reads-a-request)",
  became: 'the work a request became is linked by its team as they accept it',
  repeats: 'the request it repeats is a link: vantage_item {"actions":[{"item":"<key>","link":{"rel":"duplicates","target":"SW-12"}}]}',
  asked: 'how many people asked for a roadmap item is counted from the requests it came from',
  'declined against': 'the line a decline quotes is given with the move that declines it',
  secrets: "the hub masks what a source brings in that is shaped like a secret (VANW-909); rotate the values in the system they came from",
  parents: "the parent chain follows parent; change this item's parent",
  parts: 'a part names its parent: write parent on the part, or link it with vantage_item {"actions":[{"item":"<part>","link":{"rel":"part-of","target":"<key>"}}]}',
  links: 'links change by action: vantage_item {"actions":[{"item":"<key>","link":{"rel":"waits-on","target":"VAN-12"}}]}, with remove: true to take one away; a link made to this item is changed on the item that makes it',
  moves: 'the moves open to you come from the lifecycle',
  due: "due is the hub's reading of the due label; change labels.due to move it",
  span: "a parent's span is worked out from its parts' start and end; set them on the parts",
  goal: 'a goal\'s progress has two parts (VAN-3105): attributed, from its measure, its children and its owner\'s own work by share, or what links toward it; and attested, points its owner adds by hand. An agent measures with evidence and never attests: vantage_item {"actions":[{"item":"<key>","measure":42,"note":"the work and where it shows"}]}',
  milestone: 'a milestone rolls up what links toward it; link one with vantage_item {"actions":[{"item":"VAN-12","link":{"rel":"toward","target":"<key>"}}]}',
  exposure: "a risk's exposure is its likelihood times its impact; change labels.likelihood or labels.impact",
  proposal: "a proposal's changes are its body's proposal block; its owner answers it: vantage_item {\"actions\":[{\"item\":\"<key>\",\"accept\":true}]}",
  criteria: 'criteria are the bullets under the body\'s ## Done when; change them in the body, and tick one with vantage_item {"actions":[{"item":"<key>","tick":{"criterion":2,"commit":"<sha>"}}]}',
  shape: "the hub's: an item is shaped when the move that approves it finds every need it names met, on the agentic base a Done when list, a size, and no open unknown it waits on (VAN-5043); give the item what it lacks, and the approval is refused until then",
  horizon: 'a horizon is worked out, never set (VAN-3211): work in a running plan is now, in a draft plan is next, and in no plan is later; move it with vantage_item {"actions":[{"item":"<key>","plan":"<plan>"}]}, or out with "plan": null',
  planned: 'its place in its plan is the hub\'s reading (VAN-3211); move it with vantage_item {"actions":[{"item":"<key>","plan":"<plan>","place":"first"}]}',
  carried: "how many times it was carried is the hub's count of the sprints it left unfinished (VAN-3211)",
  unreadable: "a ticket its connector cannot read is the connector's report; open it to that connector, or unlink the wait",
  stale: "stale is the hub's: what the item was approved against moved since (VAN-3111). vantage_read <key>#footing lists it; its owner says it still holds, or moves it back to be shaped",
  money: "an epic's money is the hub's: its budget is a line of budgets (- epic <key>: 40000 USD), and its spend is read from logged hours at the time settings' rate and from its runs' costs",
  suggested: 'a suggestion is proposed with vantage_item {"actions":[{"item":"<key>","suggest":{"move":"triage","values":{"label:size":"small"},"why":{"label:size":"..."}}}]}; it changes nothing, and the move takes its values',
  [JOBS]: 'the jobs that already do what a request asks, as each stands for its asker, are the hub\'s reading of its words (VAN-3155); a person turns one on from the request, or on the Jobs page',
  alignment: 'an alignment is written with vantage_item {"actions":[{"item":"<key>","align":{"verdict":"fits","brief":"..."}}]} (guide#alignment); it changes nothing, and stands until the title or body changes',
  asks: 'an open question is answered by its person on the item; your side takes one back with vantage_item {"actions":[{"item":"<key>","withdraw":{"note":"why"}}]}, or rewords it with ask and reword',
  'next turn': "the next turn is the hub's, worked out from who holds it, the approval or question it waits on, its waits, its open lines, and whether it is delegated (VAN-3129); claim it, link a wait, delegate it, or change its Done when to move it",
  mover: "who moves next is the hub's, folded from its next turn and what it holds (ORC-4026): a run, a person's machine, a person, or a queue, since when; nobody is a fault the check that carries orders mends or raises. Act on the item to change it",
  spent: "what each team spent is the hub's, read from its runs' own time on the item and all below it (VAN-3050); shares sets what each is meant to do",
  forecast: "a forecast is the hub's, from measured flow and the waits; it never sets an item's dates. vantage_read <key>#forecast says why",
  showcase: 'a showcase is a verdict on a done item (VAN-3143): vantage_item {"actions":[{"item":"<key>","showcase":{"file":"showcase.html","sentence":"..."}}]} names its page, {"none":"why"} says it gets none, {"ask":"who it is for"} marks an item for one, and false takes a page away',
  code: "how far an item's code got is the hub's, read from its commits, releases, and deployments; name the item in a commit to link it. On this kind people move the items (VAN-3170)",
  proof: 'proof is read from the parts and the proof links; link one with vantage_item {"actions":[{"item":"<key>","link":{"rel":"proof","target":"VAN-12"}}]}, or a commit as commit:<host/owner/name>@<sha>, or its release pipeline as pipeline:<host/owner/name>@<sha>, done proof once it passed release-damnit verify; a day you attest rides on the report-done move as on',
};

/** An item's text; with `url`, its page on the hub (VAN-0005). */
export function itemText(c: Card & { /** What its desk does when this happens, a line for each step (VAN-3223). */ readonly play?: readonly string[] }, body: string, url?: string, files: readonly string[] = []): string {
  const header: Record<string, unknown> = {
    item: c.key,
    ...(url ? { url } : {}),
    kind: `${c.kind} ${c.kindName}`,
    title: c.title,
    state: `${c.state} (${c.stateText}, ${c.class.replace('-', ' ')}${c.grade ? `, ${c.grade}` : ''}${c.awaitsProof ? ', awaits proof' : ''}, since ${c.since})`,
    // On the base for people's work, a tracker's words (VAN-3154): its asker is its reporter, its owner its assignee.
    [c.trackerWords ? 'reporter' : 'asker']: c.asker ?? 'nobody',
    ...(c.askers ? { [ALSO_ASKED]: [...c.askers] } : {}),
    ...(c.filing?.filedBy ? { [FILED_BY]: c.filing.filedBy } : {}),
    ...(c.filing?.unmet ? { [UNMET]: 'has never signed in to this hub; they hear by mail' } : {}),
    ...(c.filing?.stands ? { [ASKER_STANDS]: c.filing.stands } : {}),
    ...(c.filing?.how ? { [CAME_IN]: `${c.filing.how}, on ${c.filed}${c.filing.words === 'theirs' ? "; the body is the asker's own words" : ''}` } : {}),
    ...(c.lane ? { [LANE]: c.lane } : {}),
    ...(c.targets ? { [TARGETS]: targetsLine(c.targets) } : {}),
    ...(c.play ? { [PLAY]: [...c.play] } : {}),
    ...(c.look ? { [LOOK]: lookText(c.look) } : {}),
    ...(c.askedBy ? { [ASKED_FOR]: [...c.askedBy.who], [ASKED_LANES]: askedLanes(c.askedBy) } : {}),
    [c.trackerWords ? 'assignee' : 'owner']: c.owner ?? 'none',
    ...(c.private !== undefined ? { private: c.private } : {}),
    ...(c.scope ? { scope: c.scope } : {}),
    ...(c.delegated ? { delegated: c.delegated } : {}),
    holders: [...c.holders],
    ...(c.watchers.length ? { watchers: [...c.watchers] } : {}),
    ...(c.claim ? { claim: c.claim } : {}),
    ...(c.talking ? { conversation: talkingText(c.talking, c.stateText) } : {}),
    ...(c.turn ? { 'next turn': c.turn } : {}),
    ...(c.asks ? { asks: [...c.asks] } : {}),
    ...(c.mover ? { mover: c.mover } : {}),
    ...(c.suggested ? { suggested: c.suggested } : {}),
    ...(c.jobs ? { [JOBS]: c.jobs.map((j) => matchLine(j)) } : {}),
    ...(c.aligned ? { alignment: c.aligned } : {}),
    ...(c.inPlan?.horizon ? { horizon: `${c.inPlan.horizon}, ${HORIZON_WHY[c.inPlan.horizon]}` } : {}),
    ...(Object.keys(c.labels).length ? { labels: { ...c.labels } } : {}),
    ...(c.contacts ? { contact: { ...c.contacts } } : {}),
    ...(c.tags.length ? { tags: [...c.tags] } : {}),
    ...(Object.keys(c.shares).length ? { shares: sharesInOrder(c.shares) } : {}),
    ...(c.teams ? { spent: spentLines(c.teams) } : {}),
    ...(c.parent ? { parent: c.parent } : {}),
    ...(c.inPlan?.plan ? { plan: c.inPlan.plan.key, planned: planPlaceLine(c.inPlan.plan) } : {}),
    ...(c.inPlan?.carried ? { carried: `${carriedText(c.inPlan.carried)}, unfinished when its sprint ended` } : {}),
    ...relatedFields(c.key, c.related),
    ...(c.ref ? { ref: c.ref } : {}),
    ...(c.source ? { source: `${c.source.tracker} ${c.source.ticket}` } : {}),
    ...(c.mirrored ? { [READ_ONLY]: true, [EDIT_AT]: c.mirrored.editAt } : c.source ? { [CAME_FROM]: c.source.url } : {}),
    ...(c.revision ? { revision: c.revision } : {}),
    counts: `notes ${c.counts.notes}, files ${c.counts.files}, links ${c.counts.links}, events ${c.counts.events}`,
    ...(files.length ? { files: [...files] } : {}),
    ...(c.secrets ? { secrets: `flagged: ${c.secrets}` } : {}),
    ...(c.proof ? { proof: c.proof } : {}),
    ...(c.code ? { code: codeLine(c.code) } : {}),
    ...(c.showcase ? { showcase: c.showcase } : {}),
    ...(c.span ? { span: spanText(c.span) } : {}),
    ...(c.due ? { due: dueText(c.due) } : {}),
    ...(c.milestone ? { milestone: rollupText(c.milestone) } : {}),
    ...(c.goal ? { goal: goalText(c.goal) } : {}),
    ...(c.proposal ? { proposal: proposalSummary(c.key, c.proposal) } : {}),
    ...(c.exposure ? { exposure: c.exposure } : {}),
    ...(c.criteria ? { criteria: `${c.criteria.filter((x) => x.tick).length} of ${c.criteria.length} met (${c.key}#criteria)` } : {}),
    ...(c.plan ? { shape: `${planLine(c.plan)}${c.plan.by ? ` (written by ${c.plan.by})` : ''}` } : {}),
    ...(c.stale ? { stale: movedLines(c.stale, c.key) } : {}),
    ...(c.forecast ? { forecast: c.forecast } : {}),
    ...(c.money ? { money: moneyLine(c.money) } : {}),
    ...(c.unreadable ? { unreadable: [...c.unreadable] } : {}),
    moves: c.moves.length ? [...c.moves] : 'none open to you',
  };
  const text = `---\n${stringify(header, { lineWidth: 0 })}---\n`;
  return c.hasBody ? `${text}\n${body.trim()}\n` : text;
}

/** The guide topic that holds an item's shape and the organization's rules for writing one. */
export const WRITING_TOPIC = 'guide#writing-an-item';

/** A blank item an agent fills in, for a kind's outline. Its body is the guide's to shape (`WRITING_TOPIC`). */
export function itemTemplate(labels: readonly KindLabel[], hasBody: boolean, tags: readonly SpaceTag[]): string {
  const lines = ['---', 'title: What is true when it is done, as a short sentence'];
  if (labels.length) {
    lines.push('labels:');
    // A label the kind guides says above it what it is for and when each value applies.
    for (const l of labels) lines.push(...templateComments(l), `  ${l.name}: ${l.type === 'choice' ? l.choices![0] : l.type === 'date' ? '2026-01-31' : l.type === 'text' ? 'a short value' : 1}`);
  }
  lines.push(...templateTags(tags), '---');
  if (hasBody) lines.push('', `One or two sentences: what changes, and for whom. Then the sections ${WRITING_TOPIC} names.`);
  return lines.join('\n');
}

/** The fields an edit by old text never means while the words stand elsewhere: those an action or the hub sets. */
export const KEPT_ITEM = { hub: Object.keys(FIXED), quoted: [] } as const;

/** An item's text with its opening --- where the writer left it out, or, for text with no fields, under the fields `current` holds. */
export function withFields(text: string, current?: string): string {
  const t = text.replace(/\r\n/g, '\n').replace(/^\s+(?=---\n)/, '');
  if (t.startsWith('---\n')) return t;
  if (/^(title|labels|parent|tags|shares):[\s\S]*?\n---(\n|$)/.test(t)) return `---\n${t}`;
  const head = current === undefined ? undefined : /^---\n[\s\S]*?\n---\n/.exec(current)?.[0];
  if (head) return `${head}\n${t}`;
  const title = /^#\s+(.+?)\s*\n/.exec(t);
  return title ? `---\ntitle: ${JSON.stringify(title[1])}\n---\n${t.slice(title[0].length)}` : t;
}

export function parseItemText(text: string): ItemFields {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  if (!m) throw badRequest('an item starts with its fields between --- lines, then its body; vantage_read the item for its form');
  let head: Record<string, unknown>;
  try {
    head = (parseHeader(m[1]!) ?? {}) as Record<string, unknown>;
  } catch (err) {
    throw badRequest(`the item's fields do not parse: ${(err as Error).message}`);
  }
  if (typeof head !== 'object' || Array.isArray(head)) throw badRequest("the item's fields are a YAML map");
  // The live run and the conversations on it show while they work it, and a write never sets them, so a copy read then still writes.
  const known = new Set(['title', 'labels', 'tags', 'shares', 'parent', 'plan', 'owner', 'assignee', 'scope', 'private', 'for', 'claim', 'conversation', 'touches', ...Object.keys(FIXED)]);
  const stray = Object.keys(head).filter((k) => !known.has(k));
  if (stray.length) throw badRequest(`an item has no field ${stray.join(', ')}; its fields: title, labels, tags, shares, parent, plan, owner (assignee), scope, and on a request private, and for as it is filed`);
  if (head['owner'] !== undefined && head['assignee'] !== undefined) throw badRequest('an item names its owner once: owner, or assignee on the base for people\'s work');
  const owner = head['owner'] ?? head['assignee'];
  const labels = head['labels'] ?? {};
  if (typeof labels !== 'object' || Array.isArray(labels) || labels === null) throw badRequest('labels is a map of name to value');
  for (const [k, v] of Object.entries(labels)) if (typeof v !== 'string' && typeof v !== 'number') throw badRequest(`label ${k} is a flat value; a nested value or a list is never a label${Array.isArray(v) ? `. Plain words the item carries are its tags: tags: [${v.join(', ')}] (${TAGS_TOPIC})` : ''}`);
  if (head['private'] !== undefined && typeof head['private'] !== 'boolean') throw badRequest('private is true or false: whether a request is kept to its asker and the team');
  if (head['for'] !== undefined && typeof head['for'] !== 'string') throw badRequest('for is the email of the person a new request is filed for');
  const tags = head['tags'] ?? [];
  if (!(Array.isArray(tags) ? tags : [tags]).every((t) => typeof t === 'string')) throw badRequest(`tags is a list of words: tags: [performance, security] (${TAGS_TOPIC})`);
  const fixed = Object.fromEntries(Object.entries(head).filter(([k]) => k in FIXED));
  return {
    title: typeof head['title'] === 'string' ? head['title'] : head['title'] === undefined ? undefined : String(head['title']),
    labels: labels as Record<string, LabelValue>,
    tags: (Array.isArray(tags) ? (tags as string[]) : String(tags).split(',')).map((t) => t.trim().toLowerCase()).filter(Boolean),
    shares: (head['shares'] ?? {}) as Shares,
    parent: typeof head['parent'] === 'string' ? head['parent'] : undefined,
    plan: typeof head['plan'] === 'string' ? head['plan'] : undefined,
    owner: typeof owner === 'string' ? owner : undefined,
    scope: typeof head['scope'] === 'string' ? head['scope'] : undefined,
    ...(typeof head['private'] === 'boolean' ? { private: head['private'] } : {}),
    ...(typeof head['for'] === 'string' ? { for: head['for'] } : {}),
    body: m[2]!.replace(/^\n/, '').replace(/\n$/, ''),
    ...(head['touches'] !== undefined ? { touches: marksOf(head['touches']) } : {}),
    fixed,
  };
}

/** Refuses a write that changes a field only an action or the hub sets, naming the action. */
/** The fixed fields the hub works out on each read rather than from the item's events: an older read carries older values of them, never a change. */
export const COMPUTED: ReadonlySet<string> = new Set(['source', READ_ONLY, EDIT_AT, CAME_FROM, 'url', 'counts', 'files', 'secrets', 'parents', 'parts', 'links', 'moves', 'due', 'span', 'milestone', 'goal', 'exposure', 'proposal', 'forecast', 'spent', 'money', 'proof', 'code', 'showcase', 'stale', 'next turn', 'asks', 'mover', 'suggested', 'alignment', 'shape', 'planned', 'carried', 'unreadable', 'horizon', 'asked', TARGETS, JOBS, PLAY]);

/** Refuses a write that changes a field only an action or the hub changes; `skip` names fields not compared. */
export function refuseFixed(before: ItemFields, after: ItemFields, key: string, skip: ReadonlySet<string> = new Set()): void {
  for (const [field, why] of Object.entries(FIXED)) {
    if (!(field in after.fixed) || skip.has(field)) continue;
    if (JSON.stringify(after.fixed[field]) !== JSON.stringify(before.fixed[field])) throw badRequest(`${field} is not written in ${key}'s text: ${why.replace('<key>', key)}`);
  }
}
