/**
 * An item's state is what its events say (VAN-3006). Every verb makes events, and one pure function
 * folds an event into the state before it. The store writes what the fold answers; a rebuild folds the
 * log from the start and must answer the same. No other code sets an item's state.
 */
import type { StateClass } from '@vantage/model';
import type { Grade } from './grade.ts';
import { rechecked, type Footing, type Judged, type Pin } from './footing.ts';
import { showcaseAfter, type Shot, type Showcase, type ShowcaseVerdict } from './showcase-shape.ts';
import { ticked, type TickEvidence, type Tick } from './criteria.ts';
import type { ActorKind } from './store.ts';
import type { Came } from './came-words.ts';
import { liveAfter, type LiveRun, type RunEvent } from './run-shape.ts';
import type { Failed } from './failed-shape.ts';
import type { Reached } from './reached-shape.ts';
import type { RunRecord } from './run-record.ts';
import { RESUME_MINUTES, UNFINISHED, type Claim, type ReleaseHow, type Resume } from './claim-shape.ts';
import { spentGo, type AnswerFor, type WaitBy, type Waiter, type WakeAfter, type Woke } from './wake-shape.ts';
import { shapeIn, withoutIdle, type ApprovalAsk, type Choice, type QuestionShape, type StepHeard, type StepSaid, type StepVia } from './question-shape.ts';
import type { Aligned } from './align-shape.ts';
import { goGiven, goKept, type Go, type GoGiven, type GoKept, type GoNews } from './go.ts';
import { attestedAfter, confidenceLabels, type Confidence } from './goal-owner.ts';
import type { ItemLink, LinkRel } from './link-shape.ts';
import type { Delegation, Discarded, Owner } from './owner-shape.ts';
import type { RequestSet } from './request-set-shape.ts';
import { broughtAt, lastActive } from './activity.ts';
import type { InPlan } from './in-plan.ts';
import { stepAfter, type NextEvent, type StandingStep } from './next-step.ts';
import { playAfter, type PlayEvent, type TicketPlay } from './ticket-play.ts'; import { selfStartAfter, type SelfStart, type SelfStartEvent } from './plan-auto.ts';
import type { RatedEvent } from './rating-shape.ts';
import { reviewAfter, type Review, type ReviewEvent } from './review-shape.ts';
import type { Imported, Said, TrackedChange } from './import-shape.ts';
import type { Audience, AudienceEvent } from './audience.ts';
import { notesAfter, type NoteEvent } from './note-events.ts';
import { askersAfter, type JoinedEvent } from './asker-shape.ts'; import { isSolvedAsk } from './hub-questions.ts'; import type { MaskedEvent, WithheldEvent } from './masked.ts'; export type { Choice, QuestionShape };
/** The key an agent's claim adds to who worked an item, beside its person, so a second agent's check is by identity (VAN-3135). */ export const agentWorker = (agentId: string): string => `agent:${agentId}`;

export type LabelValue = string | number;

export interface ItemState {
  readonly id: string;
  readonly orgId: string;
  readonly kindId: string;
  readonly workspaceId: string;
  /** The series it numbers in (VAN-3144): its space's, or its kind's own while the kind keeps one. */
  readonly series: string;
  readonly number: number;
  /** The series' code and the number, as the row last read it: a code that is renamed moves it with no event here. */
  readonly key: string;
  readonly ref: string | null;
  readonly title: string;
  readonly state: string;
  readonly class: StateClass;
  readonly askerId: string | null;
  /** Everyone who asked for the same request after its first asker (VAN-3155), in the order they came. */ readonly askers: readonly string[];
  /** The agent that asked for it, when an agent did: where self approval is off, it never approves it (VAN-2031). */
  readonly askerAgent: string | null;
  /** Who submitted the work it waits on: the newest move that submitted it, by a person, their agent, or the hub from a closing commit (VAN-2031). */
  readonly submitted: Submitted | null;
  /** The state it came from into the one it stands in; null for one never moved. */
  readonly enteredFrom: string | null;
  /** Delivery that failed on a stage's evidence and sent it back (VAN-3064), until newer evidence for that stage succeeds. */
  readonly failed: Failed | null;
  /** How far its code has got, on a kind whose proof only shows (VAN-3170); null while nothing landed. */
  readonly reached: Reached | null;
  readonly holders: readonly string[];
  readonly labels: Readonly<Record<string, LabelValue>>;
  readonly revision: string | null;
  readonly bodyId: string | null;
  /** Targets by relation: `part-of`, `came-from`, `waits-on`, `toward`, `relates`, `duplicates`, and `threatens` name item ids; `became` names an item id or an `incident:`; `box`, `view`, `adds`, `changes`, and `retires` name document-id#id; `decision` names a record's ULID; `proof` names an item id, a document-id#box, a `ticket:` a connector reads, or a `commit:` a Work trailer named. */
  readonly links: readonly ItemLink[];
  /** Who claims the item and until when; a claim past its end holds nothing. */
  readonly claim: Claim | null;
  /** Who may resume it first, after a run ended unfinished (VAN-3080): that run's agent, until a short time after. */
  readonly resume: Resume | null;
  /** The agent run whose act made its newest wait (ORC-1021): when the wait ends, the wake names it, and its session resumes the item. */
  readonly waiter: Waiter | null;
  /** An answer no agent has read yet, and whose agent it waits for (VAN-3146). */
  readonly answer: AnswerFor | null;
  /** The newest verdict on its showcase (VAN-3143): the page made for it, or that it gets none; null until one is given. */
  readonly showcase: Showcase | null;
  /** Who answers for it (VAN-3024): a person or a team, set by assigning it. */
  readonly owner: Owner | null;
  /** Who the owner handed it to: the owner's agents, or one named agent. */
  readonly delegate: Delegation | null;
  /** The owner held it back from their agents (VAN-3129): started work stays out of their queue until it is delegated again or has a new owner. */
  readonly heldBack: boolean;
  /** The newest run a runtime reported on it (VAN-3065): working, or how it ended and what a person did about it. */
  readonly live: LiveRun | null;
  /** The scope it serves, from the scope tree; null serves its workspace's. */
  readonly scope: string | null;
  /** Everyone who held or claimed it, in the order they first did, and each agent that claimed it as `agent:<id>`; a review is never theirs. */
  readonly workedBy: readonly string[];
  /** The state each of them first held or claimed it in (VAN-3071): a checker who takes it at the review is not one who worked it. Empty for an item whose holds came before this was kept. */
  readonly workedIn: Readonly<Record<string, string>>;
  /** The people who watch it to hear about it without holding it (VAN-6001). */
  readonly watchers: readonly string[];
  /** Its place among the items of its kind: a fractional rank, compared byte by byte; null sorts after every ranked item. */
  readonly rank: string | null;
  /** The plan it is in and its place there, in the person's order (VAN-3211); null is the backlog. */
  readonly plan: InPlan | null;
  /** A person's start (VAN-3211 point 12): who gave it, when, and what they said, with what the check keeps as it carries the item; null when nobody started it. */
  readonly go: Go | null;
  /** A finished plan's review (VAN-3211): open until its owner finishes or skips it; null for one that asks for none. */
  readonly review: Review | null;
  /** Its tags (VAN-3219): plain words from its space's list, in the order the write gave them. */ readonly tags: readonly string[];
  /** Its asker filed it open, or opened it (VAN-3155): everyone who may file in its space reads its public view while its type is open too (`isOpen`). */ readonly open: boolean;
  /** The share of it each team was given, in percent by scope (VAN-3050): a plan, never a state. */ readonly shares: Readonly<Record<string, number>>;
  readonly position: number;
  readonly events: number;
  readonly notes: number;
  readonly files: number;
  readonly runs: number;
  /** When it reached its state: the move's time, or for an imported ticket its closed time, else its opened time (VAN-3038). */
  readonly stateSince: string;
  /** When work on it began: the first move into an in-progress state, or an imported ticket's opened time when it came in under way or done; null before either. */
  readonly began: string | null;
  /** The day a person attested the work was done, YYYY-MM-DD, carried by the move into its current state; null when that move carried none (VAN-3038). */
  readonly attested: string | null;
  /** How sure its done is (VAN-3079): proven, approved, or attested, from the move that made it done; null while it is not done. */
  readonly grade: Grade | null;
  /** Set while it is discarded (VAN-3109): kept whole, read only, and out of every view; null otherwise. */
  readonly discarded: Discarded | null;
  /** What its newest approval pinned, as last judged (VAN-3111); null for an item never approved. */
  readonly footing: Footing | null;
  /** The criteria of its Done when someone ticked, each by its words, with what met it (VAN-0007). */
  readonly ticks: readonly Tick[];
  /** On a ticket: what its team said they do next, until someone outside the team writes (VAN-3094). */ readonly next: StandingStep | null;
  /** On a ticket: the steps of its desk's Playbook it follows, and the ones done (VAN-3223). */ readonly play: TicketPlay | null; /** On a plan: it starts by itself on its day, on its person's word (plan-auto.ts). */ readonly auto: SelfStart | null;
  /** The questions asked on it that nobody has answered yet, oldest first (VAN-3137): a fact beside its state, never a state. */
  readonly questions: readonly Question[];
  /** When it was filed: its first event's time, or for an imported ticket the time it opened in its tracker (VAN-3038). */
  readonly createdAt: string;
  /** When the hub last wrote it: the newest event's time, whoever wrote it. */
  readonly updatedAt: string;
  /** For an item a tracker brought: when the tracker itself last changed the ticket, as its mirror or import last read it; null for one Vantage made. */
  readonly trackedAt: string | null;
  /** Its last activity: the newest event's time, but for an item a tracker brought, the tracker's own last change, never the time its mirror or import wrote (`lastActive`). */
  readonly activeAt: string;
}

/**
 * A question open on an item (VAN-3137): its words, the answers it offers,
 * whom it asks, who asked it (a person, and the agent that asked for them
 * when one did, and its run), and when.
 */
export interface Question extends QuestionShape {
  readonly id: string;
  readonly text: string;
  /** A question asked before VAN-3142: bare labels. */
  readonly options?: readonly string[];
  readonly to: readonly Owner[];
  readonly by: string | null;
  readonly agent: string | null;
  readonly run: string | null;
  readonly at: string;
  /** On a step: what the asking side said of it since its person last pressed Explain. */
  readonly said?: StepSaid;
  /** On a step the hub cannot read: the newest report that a thing it watches changed. */
  readonly heard?: StepHeard;
}

export * from './owner-shape.ts';
export * from './run-shape.ts';
export * from './claim-shape.ts';
export * from './link-shape.ts';
export * from './import-shape.ts';

/** Who submitted work for approval: a person, the agent acting for them, or neither when the hub read it from a commit. */
export interface Submitter {
  readonly userId: string | null;
  readonly agentId: string | null;
}

export interface Submitted extends Submitter {
  readonly at: string;
}

/** What each kind of event sets. An event holds the values it set and never a body's text. */
export type EventData =
  | { readonly type: 'created'; readonly key: string; readonly number: number; /** The series it numbers in (VAN-3144); absent on an item made while each kind kept its own, whose series carries the kind's id. */ readonly series?: string; readonly kindId: string; readonly workspaceId: string; readonly ref: string | null; readonly title: string; readonly state: string; readonly class: StateClass; readonly askerId: string | null; readonly labels: Readonly<Record<string, LabelValue>>; readonly revision: string | null; readonly bodyId: string | null; readonly owner?: Owner | null; readonly scope?: string | null; readonly imported?: Imported; readonly askerAgent?: string | null; /** Who filed it, when they filed it for its asker (VAN-3155). */ readonly filedBy?: string; /** How it came in (VAN-5039); absent on an item filed before the way was kept, whose event's actor says it. */ readonly came?: Came; /** The inbox its filing took it past: its own team filed it, so it never waited there (VAN-3214). */ readonly tookOn?: string; /** A request filed open, as its type is. */ readonly open?: true }
  /** A tracker mirror read a change to the ticket (VAN-3076): what it now says, set whole, at the tracker's time of the change. Only the mirror's connector writes one. */
  | { readonly type: 'mirrored'; readonly at: string; /** When the tracker itself last changed the ticket, where the mirror read it; a fill, which reads only fields, names none. */ readonly tracked?: string; readonly title?: string; readonly state?: string; readonly class?: StateClass; readonly labels?: Readonly<Record<string, LabelValue>>; readonly owner?: Owner | null; readonly askerId?: string | null; readonly bodyId?: string; /** The contact details that changed, by name alone: what they say is kept apart from the history (contacts.ts). */ readonly contacts?: readonly string[] }
  /** One entry of the tracker's own history (VAN-3090): who changed which fields there, and when. It reports; the item's state comes from `mirrored`. */
  | { readonly type: 'tracked'; readonly said: Said; readonly changes: readonly TrackedChange[] }
  | { readonly type: 'changed'; readonly title?: string; readonly labels?: Readonly<Record<string, LabelValue | null>>; readonly revision?: string; readonly bodyId?: string; readonly by?: WaitBy; /** The move the item just made set it (VAN-3175). */ readonly onMove?: true }
  /** `on` is the day the mover attests the work was done, on a report-done move only (VAN-3038). */
  /** `submits` names who submitted the work, on a move into the state that waits on proof: a report done, a finish, or a closing commit the hub read (VAN-2031). */
  /** `grade` is how sure a move into a done state is (VAN-3079); a move made before grades is graded from who made it. */
  /** `options` are the answers a question offers; `answer` is the one a person picked, on the move that answers it (VAN-3065). */
  /** `pin` is what an approval keeps: the item's climb, each thing with its version (VAN-3111). */
  | { readonly type: 'moved'; readonly from: string; readonly to: string; readonly class: StateClass; readonly note?: string; readonly revision?: string; readonly question?: true; readonly options?: readonly string[]; readonly answer?: string; readonly accepted?: readonly string[]; readonly on?: string; readonly proven?: string; readonly submits?: Submitter; readonly grade?: Grade; readonly pin?: Pin; readonly open?: readonly string[]; /** Failed delivery that sent it back (VAN-3064). */ readonly failed?: Omit<Failed, 'at'>; /** Finished work closed on its proof, with the steps nobody took (VAN-3212). */ readonly onProof?: { readonly skipped: readonly string[] }; /** Who its note is for; the team when absent. */ readonly audience?: Audience; /** Its note is a reply that waits for a person's Send. */ readonly draft?: true; /** The hub closed it because whoever asked stopped answering (VAN-3223): their next word opens it again. */ readonly quiet?: true }
  /** A verdict that an approved item still holds on what moved under it (VAN-3111): the versions it judged, which no longer make it stale. */
  | { readonly type: 'rechecked'; readonly judged: Judged; readonly note?: string }
  /** A waiting decision on its ground leaves it standing however it is ruled (VAN-0025); `on` is `record:<id>` or `conflict:<n>`. */
  | { readonly type: 'stood'; readonly on: string; readonly name: string; readonly note?: string }
  /** A criterion of its Done when met, by its words, with what met it; and one opened again, with why (VAN-0007). */
  | { readonly type: 'ticked'; readonly text: string; readonly evidence: TickEvidence; readonly run?: string }
  | { readonly type: 'unticked'; readonly text: string; readonly note?: string }
  /** Its kind moved onto another lifecycle (VAN-3071): the state it stood in is no longer drawn, and the kind's restate map put it here; or the state it stands in changed class, and `from` and `to` are the same (VAN-3079). No gate is passed; the save of the kind is the act. */
  /** The item took another number (VAN-3144): it moved to its space's series, or to another space's. `from` is the key it held. */
  | { readonly type: 'renumbered'; readonly series: string; readonly number: number; readonly key: string; readonly from: string }
  /** The item became another kind (VAN-3144): it stands in a state of the new kind's lifecycle. `workspaceId` is there when the kind is another space's, and the item moved to it. */
  | { readonly type: 'rekinded'; readonly kindId: string; readonly from: string; readonly state: string; readonly class: StateClass; readonly workspaceId?: string }
  /** It moved into an area of its space, or back out to the space (VAN-2033): only the workspace it sits in changes. */
  | { readonly type: 'relocated'; readonly workspaceId: string; readonly from: string; readonly why?: string }
  | { readonly type: 'restated'; readonly from: string; readonly to: string; readonly class: StateClass; readonly version: string }
  /** Its kind no longer has a label it held (VAN-3085): the kind's relabel map moved the value to another label, or took it off (null). No gate is passed; the save of the kind is the act. */
  | { readonly type: 'relabeled'; readonly labels: Readonly<Record<string, LabelValue | null>>; readonly version: string }
  /** Its proof now earns a done item another grade, with no move (VAN-3079): a part it waits on was certified. Only the hub writes one. */
  | { readonly type: 'graded'; readonly grade: Grade; readonly note?: string }
  /** How far the item's code has got, on a kind whose proof only shows (VAN-3170): it moves nothing. Null when it is no longer there. Only the hub writes one. */
  | { readonly type: 'reached'; readonly reach: Reached | null }
  /** `back` marks a run taking back a claim its beats lost, once they come again (VAN-3080). */
  | { readonly type: 'claimed'; readonly userId: string; readonly until: string; readonly agentId?: string | null; readonly run?: string; readonly back?: true; readonly estimate?: number; /** When its work began, where that was before the claim (VAN-3169). */ readonly began?: string; readonly after?: WakeAfter }
  /** No longer written: a beat moves the claim's end in its row (VAN-3121). An old log still holds them, and they fold. */
  | { readonly type: 'renewed'; readonly until: string }
  | { readonly type: 'ran'; readonly run: RunRecord }
  | { readonly type: 'erased'; readonly reason: string }
  /** What the hub kept out for looking like a secret (`masked.ts`): a value masked, or a file an app sent that it deleted. The item is flagged, so its people have the secret changed. */
  | MaskedEvent | WithheldEvent
  // A discard and its undo (VAN-3109); `to` is the id of the item that replaced it.
  | { readonly type: 'discarded'; readonly by: string; readonly note: string; readonly to?: string }
  | { readonly type: 'restored'; readonly by: string; readonly note?: string }
  | { readonly type: 'held'; readonly userId: string }
  /** `how` says how the claim it ends ended (VAN-3080); absent on a release from before it was kept, or one that ends a hold alone. */
  | { readonly type: 'released'; readonly userId: string; readonly how?: ReleaseHow; readonly until?: string; /** For a stop: the run it stops, and why (VAN-3064). */ readonly run?: string; readonly note?: string }
  /** `asked` is the watch a request's asker starts with (VAN-3155): the hub's own, by its filing. */
  | { readonly type: 'watched'; readonly userId: string; readonly asked?: true }
  | { readonly type: 'unwatched'; readonly userId: string }
  | NoteEvent
  | AudienceEvent | JoinedEvent | NextEvent | PlayEvent | SelfStartEvent
  /** A runtime reports its run as it goes (VAN-3065), and a person retries, refines, or withdraws a run that ended asking for them. */
  | RunEvent
  /** A goal's value now (VAN-3085), with why, and where it was read when a connector's fact gave it. Only a measure sets `current`. */
  | { readonly type: 'measured'; readonly value: number; readonly note?: string; readonly from?: string }
  /** What a goal's owner vouches for on top of what the record shows (VAN-3105): points of the way, a negative takes some back, and a note naming the work it covers. Only an attestation sets `attested`. */
  | { readonly type: 'attested'; readonly points: number; readonly note: string }
  /** How sure a goal's owner is of it (VAN-3161): only this sets its `confidence`, and only its owner makes one. */
  | { readonly type: 'confidence'; readonly level: Confidence; readonly note?: string }
  /** `shot` says what a picture shows (VAN-3143): its screen, before or after the change, and the data it was taken on. */
  | { readonly type: 'attached'; readonly fileId: string; readonly name: string; readonly size: number; readonly contentType: string; readonly caption?: string; readonly shot?: Shot; /** A file its asker added is public by itself; any other follows the note that names it. */ readonly audience?: 'public'; /** The note it came with, by its event's position: an answer by mail, whose files are read after its words. */ readonly note?: number }
  /** A file removed from the item, its bytes deleted (detach.ts): which file by name, and why. */
  | { readonly type: 'detached'; readonly fileId: string; readonly name: string; readonly note: string }
  /** A verdict on a done item's showcase (VAN-3143): the page made for it, or that it gets none. */
  | ({ readonly type: 'showcased' } & ShowcaseVerdict)
  | { readonly type: 'placed'; readonly rank: string | null }
  /** Its tags changed (VAN-3219): the whole set it holds now, and what was added and taken off. */
  | { readonly type: 'tagged'; readonly tags: readonly string[]; readonly added?: readonly string[]; readonly removed?: readonly string[] }
  | { /** Each team's share of it now, the whole set (shares.ts). */ readonly type: 'allocated'; readonly shares: Readonly<Record<string, number>> }
  | { readonly type: 'planned'; readonly plan: InPlan | null; /** The plan joined, or the one left, by key and title as it stood. */ readonly named: string; /** The plan it left for this one. */ readonly was?: string; /** It only moved within the plan. */ readonly moved?: true; /** It joined at a place its writer named, which the hub's own ordering leaves alone (VAN-3211). */ readonly placed?: true }
  /** A goal's link up may carry its share of that parent (VAN-3104); linking the same target again with another share changes it. `why` is one line on a wait the hub or a planner worked out (VAN-3211). */
  | { readonly type: 'linked'; readonly rel: LinkRel; readonly target: string; readonly share?: number; readonly by?: WaitBy; readonly why?: string; /** The commit it links says the item is done (VAN-3170). */ readonly closes?: true }
  /** A question asked on the item, of the people `to` names (VAN-3137); it moves nothing. */
  | RatedEvent
  | ({ readonly type: 'asked'; readonly id: string; readonly text: string; readonly options?: readonly string[]; readonly to: readonly Owner[]; readonly by: string | null; readonly agent?: string | null; readonly run?: string } & QuestionShape)
  /** An open question in new words and shape (VAN-3147); whom it asks, who asked, and its run stay. */
  | ({ readonly type: 'reworded'; readonly asked: string; readonly text: string } & QuestionShape)
  /** An open question answered: the option picked, the words, or both; it moves nothing and clears the question. */
  | { readonly type: 'answered'; readonly asked: string; /** An approver's yes on a request (VAN-3155 point 8). */ readonly approved?: ApprovalAsk; /** An approver's no to the words of a reply: it holds the draft until they change. */ readonly refused?: ApprovalAsk; readonly answer?: string; readonly picks?: readonly string[]; readonly text?: string; /** The pictures it holds, each a file on the item (VAN-3065). */ readonly files?: readonly { readonly id: string; readonly name: string }[]; /** The values a question that asks for them was answered with (ORC-2007 point 3), by field name. */ readonly values?: Readonly<Record<string, string>>; /** On a step its person says they did: what the side that asked runs now, since the press is no proof (VAN-3188). */ readonly verify?: string; /** The person whose answer starts the item when no session that asked resumes it (answer-go.ts). */ readonly go?: string; /** The Sprout conversation that asked, which hears it as its next message (sprout/answer-back.ts); `held` while more of what it asked is open. */ readonly chat?: string; readonly held?: true; /** On a step found done: who saw it, and what made them look. */ readonly via?: StepVia; readonly when?: string }
  /** A person pressed Explain on a card (VAN-0014 point 7), and then its explanation came: neither moves anything. The press counts against the card's writer (an agent, a job, a person, or a hub line by its title); `to` is who writes it: the run working the item, or `sprout`. */
  | { readonly type: 'explain-asked'; readonly asked: string; readonly writer: { readonly kind: 'agent' | 'job' | 'person' | 'hub'; readonly name: string }; readonly to: string; /** The card is a card of steps: each open step is explained, or taken back. It keeps how many steps the hub's look at the press found done, and the steps left for Sprout when another writer has the rest. */ readonly steps?: { readonly found: number; readonly sprout?: readonly string[] } }
  | { readonly type: 'explained'; readonly asked: string; readonly text: string; readonly by: 'sprout' | 'agent'; /** On a step, from Sprout: it may not be needed, and only the side that asked takes it back. */ readonly doubt?: true }
  /** A report that a thing an open step watches changed, where the hub cannot read the thing (VAN-3188): a hint for its person and for the run that waits, never an end. */
  | { readonly type: 'heard'; readonly asked: string; readonly thing: string; readonly by: string; readonly event?: string }
  /** An open question withdrawn by the side that asked it, with why: the fact that settled it, or that it was asked in error. It answers nothing and clears the question. */
  | { readonly type: 'withdrawn'; readonly asked: string; readonly note: string; }
  /** A run in the catalog the item waits on ended (ORC-1019): how, why when not well, and its page. */
  | { readonly type: 'waited'; readonly target: string; readonly state: string; readonly well: boolean; readonly reason?: string; readonly link?: string }
  | { readonly type: 'unlinked'; readonly rel: LinkRel; readonly target: string }
  /** The wait an agent run made ended (ORC-1021): the run's session resumes the item. */
  | ({ readonly type: 'woke' } & Woke)
  /** The hub took a card off a person's Inbox by a standing rule of what may wait on a person (ask-rules.ts): which rule, and since when it stood, what the card asked, and what the hub did and how to go back. It moves nothing. */
  | { readonly type: 'unasked'; readonly rule: string; readonly since: string; readonly ask: string; readonly note: string }
  | { readonly type: 'told'; /** What moved on an item that has a go and why, its log line (VAN-5041 point 16); `quiet` when no conversation was told. */ readonly news: string; /** The same lines in the three parts a woken turn tells. */ readonly parts?: GoNews; readonly quiet?: true; /** The items this pass started or started again, by id. */ readonly started?: readonly string[]; /** The items a start failed on, by id, each with why: each waits for its person to start it again. */ readonly failed?: Readonly<Record<string, string>>; /** On a running plan, whose starts in it this tells of, by id. */ readonly by?: string; /** Kept from before the go: a person's press on Start again, by id. */ readonly again?: readonly string[] }
  /** A person's start, its taking back, and what the check keeps on it as it carries the item (VAN-3211 point 12). */
  | ({ readonly type: 'go' } & GoGiven) | { readonly type: 'go-off'; readonly note: string } | ({ readonly type: 'go-kept' } & GoKept)
  /** A finished plan's review opened, or its owner ended it (VAN-3211). */
  | ({ readonly type: 'review' } & ReviewEvent)
  /** Values proposed for a move's needs, with why; it changes nothing (VANR-391). */
  | { readonly type: 'suggested'; readonly from: string; readonly to: string; readonly values: Readonly<Record<string, LabelValue>>; readonly why: Readonly<Record<string, string>>; readonly duplicate?: string; readonly unsure?: string; /** The requests it shares one need with (VAN-3155). */ readonly set?: RequestSet }
  /** The item weighed against what its program wrote down (VAN-3151); it changes nothing. */
  | ({ readonly type: 'aligned' } & Aligned)
  /** A piece an item split into (VAN-0007): its source, by id and key, and the links the splitter chose for it. */
  | { readonly type: 'split'; readonly from: string; readonly key: string; readonly links: readonly ItemLink[] }
  /** An item took another in (VAN-0007): the other, by id and key, the links it carried over, and how many notes. */
  | { readonly type: 'merged'; readonly from: string; readonly key: string; readonly links: readonly ItemLink[]; readonly notes: number }
  | { readonly type: 'assigned'; readonly owner: Owner | null; readonly onMove?: true }
  /** `held` marks an owner holding it back from their agents (VAN-3129), not only taking a delegation back. */
  | { readonly type: 'delegated'; readonly to: Delegation | null; readonly held?: true; readonly onMove?: true }
  | { readonly type: 'scoped'; readonly scope: string | null }
  /** A person's hours on the item for one day (VAN-3095): the newest for a person and day counts, and 0 takes it back. `line` is the charge line they picked when more than one fits. */
  | { readonly type: 'timed'; readonly userId: string; readonly day: string; readonly hours: number; readonly note?: string; readonly line?: string }
  /** A round of a checkpoint as its person keeps it on the item (VAN-3161): each field's words, `draft` when a job wrote them, `sent` once the person sent it on. Only that person and their manager read it. */
  | { readonly type: 'checkpoint'; readonly userId: string; readonly checkpoint: string; readonly occurrence: string; readonly fields: Readonly<Record<string, string>>; readonly draft?: true; readonly sent?: true }
  /** A named check's answer (VAN-3063): whether it passed, the value it read, why the call gave none, and the connector that called it. It changes nothing itself; the walk reads it as evidence. */
  | { readonly type: 'checked'; readonly check: string; readonly pass: boolean; readonly read?: string; readonly error?: string; readonly missing?: true; readonly connector: string }
  /** A feature switch that names the item changed (VAN-3171): the switch, by the store's id and its name, the tier it is set for, whether it is on, and the connector that read it. It changes nothing itself; the walk reads it as evidence. */
  | { readonly type: 'switched'; readonly switch: string; readonly name: string; readonly tier: string; readonly on: boolean; readonly connector: string }
  /** The plan a proposal was made against (VAN-3028): each item it changes, by id, at the position of its last event then. */
  | { readonly type: 'against'; readonly items: Readonly<Record<string, number>> };

export type EventType = EventData['type'];

export * from './run-record.ts';
export * from './item-limits.ts';

export interface ItemEvent {
  readonly position: number;
  readonly id: string;
  readonly itemId: string;
  readonly at: string;
  readonly data: EventData;
  /** What kind of actor made it: the hub's own (`system`) move grades an old move into done as proven (VAN-3079). */
  readonly by?: ActorKind;
  /** Who made it; none for the hub. */ readonly actorId?: string | null;
}

/** The grade of a move into done (VAN-3079): the one it names, or for a move made before grades, proven when the hub made it on its own and attested otherwise. */
function movedGrade(d: Extract<EventData, { type: 'moved' }>, by: ItemEvent['by']): Grade | null {
  if (d.class !== 'done') return null;
  return d.grade ?? (by === 'system' && !d.submits ? 'proven' : 'attested');
}

/** A question without what was said of it: a new round of Explain starts clean. */
function unsaid(q: Question): Question {
  if (!q.said) return q;
  const { said: _said, ...rest } = q;
  return rest;
}

/** Folds one event into the state before it; `undefined` before the first event. */
export function fold(before: ItemState | undefined, e: ItemEvent, orgId: string): ItemState {
  const d = e.data;
  if (d.type === 'created') {
    if (before) throw new Error(`item ${e.itemId} is created twice`);
    return {
      id: e.itemId,
      orgId,
      kindId: d.kindId,
      workspaceId: d.workspaceId,
      series: d.series ?? d.kindId,
      number: d.number,
      key: d.key,
      ref: d.ref,
      title: d.title,
      state: d.state,
      class: d.class,
      askerId: d.askerId, askers: [], next: null, play: null, auto: null,
      askerAgent: d.askerAgent ?? null,
      submitted: null,
      enteredFrom: null,
      failed: null,
      reached: null,
      holders: [],
      claim: null,
      resume: null,
      waiter: null,
      answer: null,
      showcase: null,
      owner: d.owner ?? null,
      delegate: null,
      heldBack: false,
      live: null,
      scope: d.scope ?? null,
      workedBy: [],
      workedIn: {},
      watchers: [],
      rank: null,
      plan: null,
      go: null,
      review: null,
      tags: [], open: d.open === true, shares: {},
      labels: d.labels,
      revision: d.revision,
      bodyId: d.bodyId,
      links: [],
      position: e.position,
      events: 1,
      notes: 0,
      files: 0,
      runs: 0,
      // An imported ticket keeps the tracker's own dates; the log itself is never backdated.
      stateSince: d.imported?.closed ?? d.imported?.opened ?? e.at,
      began: d.imported && (d.class === 'in-progress' || d.class === 'done') ? d.imported.opened : null,
      attested: null,
      // Made done (an imported ticket the tracker closed) on someone's word.
      grade: d.class === 'done' ? 'attested' : null,
      discarded: null,
      footing: null,
      ticks: [],
      questions: [],
      // Filed when its asker filed it: a ticket a tracker brought, the day it opened there.
      createdAt: d.imported?.opened ?? d.came?.at ?? e.at,
      updatedAt: e.at,
      ...broughtAt(d.imported, e.at),
    };
  }
  if (!before) throw new Error(`event ${e.id} comes before item ${e.itemId} was created`);
  const s = { ...before, position: e.position, events: before.events + 1, updatedAt: e.at, ...lastActive(before, e), ...stepAfter(before, e), ...playAfter(before, e), ...selfStartAfter(before, e) };
  const keysOf = (userId: string, agentId?: string | null): string[] => [userId, ...(agentId ? [agentWorker(agentId)] : [])];
  const worked = (userId: string, agentId?: string | null): readonly string[] => [...before.workedBy, ...keysOf(userId, agentId).filter((k) => !before.workedBy.includes(k))];
  const workedIn = (userId: string, agentId?: string | null): Readonly<Record<string, string>> => ({ ...Object.fromEntries(keysOf(userId, agentId).filter((k) => !before.workedBy.includes(k)).map((k) => [k, before.state])), ...before.workedIn });
  switch (d.type) {
    case 'changed': {
      const labels: Record<string, LabelValue> = { ...before.labels };
      for (const [k, v] of Object.entries(d.labels ?? {})) {
        if (v === null) delete labels[k];
        else labels[k] = v;
      }
      return { ...s, ...(d.title !== undefined ? { title: d.title } : {}), labels, ...(d.revision !== undefined ? { revision: d.revision } : {}), ...(d.bodyId !== undefined ? { bodyId: d.bodyId } : {}), ...(d.by && before.claim?.run === d.by.run ? { waiter: { ...d.by, at: e.at } } : {}) };
    }
    case 'moved': {
      // A move made from proof is placed when its newest proof landed (VAN-3057), never later than the move itself.
      const at = d.proven && d.proven < e.at ? d.proven : e.at;
      // A closed item asks nobody anything (VAN-3137): its open questions close with it.
      return { ...s, ...(d.class === 'done' ? { questions: [] } : before.class === 'done' ? { questions: before.questions.filter((q) => !isSolvedAsk(q)) } : {}), state: d.to, class: d.class, review: d.class === 'done' ? before.review : null, stateSince: at, enteredFrom: d.from, failed: d.failed ? { ...d.failed, at } : before.failed?.stage === d.to ? null : before.failed, began: before.began ?? (d.class === 'in-progress' ? at : null), attested: d.on ?? null, grade: movedGrade(d, e.by), ...(d.revision !== undefined ? { revision: d.revision } : {}), ...(d.submits ? { submitted: { ...d.submits, at } } : {}), ...(d.pin ? { footing: { at: e.at, ...d.pin } } : {}), notes: before.notes + (d.note ? 1 : 0) };
    }
    case 'mirrored': {
      const moved = d.state !== undefined && d.state !== before.state;
      return {
        ...s,
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.labels !== undefined ? { labels: d.labels } : {}),
        ...(d.owner !== undefined ? { owner: d.owner } : {}),
        ...(d.askerId !== undefined ? { askerId: d.askerId, askers: askersAfter({ askerId: d.askerId, askers: before.askers }) } : {}),
        ...(d.bodyId !== undefined ? { bodyId: d.bodyId } : {}),
        ...(moved ? { state: d.state!, class: d.class ?? before.class, stateSince: d.at, enteredFrom: before.state, began: before.began ?? (d.class === 'in-progress' ? d.at : null), grade: (d.class ?? before.class) === 'done' ? 'attested' : null } : {}),
        ...(moved && (d.class ?? before.class) === 'done' ? { questions: [] } : {}),
      };
    }
    case 'renumbered':
      return { ...s, series: d.series, number: d.number, key: d.key };
    case 'rekinded':
      return { ...s, reached: null, kindId: d.kindId, ...(d.workspaceId ? { workspaceId: d.workspaceId } : {}), state: d.state, class: d.class, ...(d.state !== before.state ? { stateSince: e.at, enteredFrom: before.state } : {}) };
    case 'relocated':
      return { ...s, workspaceId: d.workspaceId };
    case 'restated': {
      const grade = d.class === 'done' ? (before.grade ?? 'attested') : null;
      // Its state only changed class: it reached the state when it did, from where it came.
      if (d.from === d.to) return { ...s, class: d.class, grade, began: before.began ?? (d.class === 'in-progress' ? e.at : null) };
      return { ...s, state: d.to, class: d.class, stateSince: e.at, enteredFrom: d.from, began: before.began ?? (d.class === 'in-progress' ? e.at : null), grade };
    }
    case 'relabeled': {
      const labels: Record<string, LabelValue> = { ...before.labels };
      for (const [k, v] of Object.entries(d.labels)) {
        if (v === null) delete labels[k];
        else labels[k] = v;
      }
      return { ...s, labels };
    }
    case 'ticked':
      return { ...s, ticks: ticked(before.ticks, d.text, { text: d.text, evidence: d.evidence, at: e.at, ...(d.run ? { run: d.run } : {}) }) };
    case 'unticked':
      return { ...s, ticks: ticked(before.ticks, d.text, null), notes: before.notes + (d.note ? 1 : 0) };
    case 'rechecked':
      return before.footing ? { ...s, footing: rechecked(before.footing, d.judged), notes: before.notes + (d.note ? 1 : 0) } : s;
    case 'reached':
      return { ...s, reached: d.reach };
    case 'graded':
      return before.class === 'done' ? { ...s, grade: d.grade } : s;
    case 'held':
      return before.holders.includes(d.userId) ? s : { ...s, holders: [...before.holders, d.userId], workedBy: worked(d.userId), workedIn: workedIn(d.userId) };
    case 'released': {
      const ends = before.claim?.userId === d.userId ? before.claim : null;
      // A run that ended unfinished leaves its item held for its agent a short time (VAN-3080).
      const resume = ends?.agentId && d.how && UNFINISHED.includes(d.how) ? { agentId: ends.agentId, run: ends.run, until: new Date(Date.parse(e.at) + RESUME_MINUTES * 60_000).toISOString() } : ends ? null : before.resume;
      return { ...s, holders: before.holders.filter((h) => h !== d.userId), claim: ends ? null : before.claim, resume };
    }
    case 'watched':
      return before.watchers.includes(d.userId) ? s : { ...s, watchers: [...before.watchers, d.userId] };
    case 'unwatched':
      return { ...s, watchers: before.watchers.filter((w) => w !== d.userId) };
    case 'claimed':
      return { ...s, holders: before.holders.includes(d.userId) ? before.holders : [...before.holders, d.userId], workedBy: worked(d.userId, d.agentId), workedIn: workedIn(d.userId, d.agentId), claim: { userId: d.userId, agentId: d.agentId ?? null, run: d.run ?? `user:${d.userId}`, until: d.until }, resume: null, waiter: before.waiter?.run === d.run ? null : before.waiter, answer: null };
    case 'renewed':
      return { ...s, claim: before.claim ? { ...before.claim, until: d.until } : null };
    case 'ran':
      return { ...s, runs: before.runs + 1 };
    case 'discarded':
      return { ...s, discarded: { at: e.at, by: d.by, note: d.note, ...(d.to ? { to: d.to } : {}) } };
    case 'restored':
      return { ...s, discarded: null };
    case 'erased':
      return { ...s, title: ERASED, labels: {}, tags: [], shares: {}, ref: null, revision: null, bodyId: null };
    case 'noted':
    case 'note-edited':
    case 'note-retracted':
    case 'note-settled':
    case 'note-reopened':
      return { ...s, notes: notesAfter(before.notes, d) };
    case 'asked':
      return { ...s, questions: [...before.questions.filter((q) => q.id !== d.id), { id: d.id, text: d.text, ...shapeIn(withoutIdle(d)), ...(d.options ? { options: d.options } : {}), to: d.to, by: d.by, agent: d.agent ?? null, run: d.run ?? null, at: e.at }], ...(d.agent && d.run && d.by && before.claim?.run === d.run ? { waiter: { run: d.run, agentId: d.agent, userId: d.by, at: e.at } } : {}) };
    case 'reworded':
      return { ...s, questions: before.questions.map((q) => (q.id === d.asked ? { id: q.id, text: d.text, ...shapeIn(withoutIdle(d)), to: q.to, by: q.by, agent: q.agent, run: q.run, at: q.at } : q)) };
    case 'answered': {
      // An answer goes back to whoever asked (VAN-3146): the agent that asked, or, when the hub asked, the owner's agents; a person who asked is told.
      const q = before.questions.find((x) => x.id === d.asked);
      const answer = q && !q.approval && !d.chat && (q.agent || q.by === null) ? { agentId: q.agent, userId: q.agent ? q.by : null, at: e.at, ...(d.go ?? before.answer?.go ? { go: d.go ?? before.answer!.go! } : {}) } : before.answer;
      // The side that asked ended its own step from the session at work, or the hub sent its answer to the conversation that asked: nobody waits on it any more.
      return { ...s, questions: before.questions.filter((x) => x.id !== d.asked), answer, ...((d.via === 'agent' && before.claim) || (d.chat && q?.run && before.waiter?.run === q.run) ? { waiter: null } : {}) };
    }
    case 'withdrawn':
      return { ...s, questions: before.questions.filter((q) => q.id !== d.asked) };
    case 'stood':
      return d.note ? { ...s, notes: before.notes + 1 } : s;
    case 'explain-asked':
      // A press on a card of steps starts a new round: each open step is explained again, or taken back.
      return d.steps ? { ...s, questions: before.questions.map(unsaid) } : s;
    case 'explained':
      return before.questions.some((q) => q.id === d.asked && q.step) ? { ...s, questions: before.questions.map((q) => (q.id === d.asked ? { ...q, said: { text: d.text, by: d.by, ...(d.doubt ? { doubt: true as const } : {}) } } : q)) } : s;
    case 'heard':
      return { ...s, questions: before.questions.map((q) => (q.id === d.asked ? { ...q, heard: { at: e.at, by: d.by, thing: d.thing, ...(d.event ? { event: d.event } : {}) } } : q)) };
    case 'waited':
    case 'told':
    case 'unasked':
    case 'suggested':
    case 'aligned':
      return s;
    case 'measured':
      return { ...s, labels: { ...before.labels, current: d.value }, notes: before.notes + (d.note ? 1 : 0) };
    case 'attested':
      return { ...s, labels: { ...before.labels, attested: attestedAfter(before.labels['attested'], d.points) }, notes: before.notes + 1 };
    case 'confidence':
      return { ...s, labels: { ...before.labels, ...confidenceLabels(d.level, e.at) } };
    case 'attached':
      return { ...s, files: before.files + 1 };
    case 'detached':
      return { ...s, files: Math.max(0, before.files - 1) };
    case 'showcased': {
      const { type: _t, ...verdict } = d;
      return { ...s, showcase: showcaseAfter(before.showcase, verdict, e.at) };
    }
    case 'placed':
      return { ...s, rank: d.rank };
    case 'planned':
      return { ...s, plan: d.plan };
    case 'go': {
      const { type: _t, ...given } = d;
      // A start past its waits goes on now, so no session still waits to resume it: a builder opens in its place.
      return { ...s, go: goGiven(given, e.at, e.position, before.links.flatMap((l) => (l.rel === 'waits-on' ? [l.target] : []))), answer: spentGo(before.answer), ...(d.past ? { waiter: null } : {}) };
    }
    case 'go-off':
      return { ...s, go: null };
    case 'go-kept':
      return before.go ? { ...s, go: goKept(before.go, d) } : s;
    case 'review':
      return { ...s, review: reviewAfter(before.review, d, e.at) };
    case 'tagged':
      return { ...s, tags: d.tags };
    case 'allocated': return { ...s, shares: d.shares };
    case 'joined':
      return { ...s, askers: askersAfter(before, d.userId) };
    case 'opened':
      return { ...s, open: d.open };
    case 'linked': {
      const link: ItemLink = { rel: d.rel, target: d.target, ...(d.share !== undefined ? { share: d.share } : {}) };
      const at = before.links.findIndex((l) => l.rel === d.rel && l.target === d.target);
      const waiter = d.by && before.claim?.run === d.by.run ? { waiter: { ...d.by, at: e.at } } : {};
      if (at < 0) return { ...s, links: [...before.links, link], ...waiter };
      return d.share === undefined || before.links[at]!.share === d.share ? { ...s, ...waiter } : { ...s, links: before.links.map((l, i) => (i === at ? link : l)), ...waiter };
    }
    case 'unlinked':
      return { ...s, links: before.links.filter((l) => !(l.rel === d.rel && l.target === d.target)) };
    case 'woke':
      // A hint ends no wait: the session it wakes still waits when its try fails.
      return { ...s, waiter: d.hint ? before.waiter : null, resume: { agentId: d.agentId, run: d.run, until: d.until, woke: true } };
    case 'split':
    case 'merged': {
      const add = [...(d.type === 'split' ? [{ rel: 'came-from' as const, target: d.from }] : []), ...d.links];
      return { ...s, links: [...before.links, ...add.filter((l, i) => !before.links.some((b) => b.rel === l.rel && b.target === l.target) && add.findIndex((x) => x.rel === l.rel && x.target === l.target) === i)] };
    }
    case 'assigned':
      return { ...s, owner: d.owner, heldBack: false };
    case 'delegated':
      return { ...s, delegate: d.to, heldBack: !d.to && d.held === true };
    case 'run-started':
    case 'run-stepped':
    case 'run-ended':
    case 'run-acted':
      return { ...s, live: liveAfter(before.live, d, e.at) };
    case 'scoped':
      return { ...s, scope: d.scope };
    case 'checked':
      // A newer pass of the check that failed clears the mark (VAN-3064).
      return d.pass && before.failed?.check === d.check ? { ...s, failed: null } : s;
    case 'against': case 'switched': case 'tracked': case 'timed': case 'checkpoint': case 'masked': case 'withheld': case 'note-audience': case 'next': case 'play': case 'self-start': case 'rated':
      return s;
  }
}

export const ERASED = '(erased)';

/** The item a log folds to. */
export function replay(events: readonly ItemEvent[], orgId: string): ItemState | undefined {
  return events.reduce<ItemState | undefined>((s, e) => fold(s, e, orgId), undefined);
}
