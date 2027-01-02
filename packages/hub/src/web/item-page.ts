/**
 * What the hub reads for one tracked item's page (VAN-5017): its card, its
 * moves, its timeline, and everything around it. item-model.ts lays it out
 * for the app, which draws it as a case file.
 */
import type { DeskFacts } from './item-desk.ts';
import type { Starting } from '@vantage/layout';
import type { FootingChanges } from '../tracking/footing-changes.ts';
import type { ItemFile } from '../tracking/item-pages.ts';
import type { ItemLock } from './item-lock.ts';
import type { CommentShown } from '../page-comments/contract.ts';
import type { StartOffer } from '../sprout/item-start.ts';
import type { RunWaits } from '../sprout/run-waits.ts';
import type { BaseKind, KeyLinks } from '@vantage/model';
import type { Snoozed } from '../desk/snooze.ts';
import type { AskedGot } from '../review/contract.ts';
import type { Card } from '../tracking/read.ts';
import type { MoveOption } from '../tracking/gate.ts';
import type { GoalPage } from './goal-view.ts';
import type { Barred, EvidenceRow } from './work-evidence.ts';
import type { QuestionKind } from './item-tree.ts';
import type { Frontier } from '../tracking/frontier.ts';
import type { Steps } from '../forecast/steps.ts';
import type { InsightActs } from './insight-view.ts';
import type { ItemTalk } from './item-notes.ts';
import type { NoteWrite } from './notes-model.ts';
import type { ItemAgents } from './item-runs-data.ts';
import type { StepJob } from '../tracking/plan-ready.ts';
import type { Alignment } from '../tracking/align.ts';
import type { StartAhead } from '../tracking/start.ts';
import type { StartView } from './item-start.ts';
import type { RunSheet } from './item-run.ts';
import type { ItemPlan } from '../tracking/schedule.ts';
import type { GoLead, Named } from './item-go.ts';
import type { HeldUp } from '../tracking/held-up.ts';

import type { ParentTurn } from './item-parent.ts';
import type { EpicRoute } from './epic-graph.ts';
import type { FeatureRow } from './item-crossing.ts';

export interface ItemPageModel {
  readonly card: Card;
  /** Where an epic fits in the plan (epic-route.ts). */
  readonly route?: EpicRoute | undefined;
  /** For a piece of work with no parts: the other work on each feature it names, which its card draws (item-crossing.ts). */
  readonly features?: readonly FeatureRow[] | undefined;
  /** What changed under it since its approval, when it is stale (footing-changes.ts). */
  readonly changed?: FootingChanges | undefined;
  /** Its parent's parts and what it waits on the reader to do (item-parent.ts). */
  readonly parent?: ParentTurn | undefined;
  /** Every step to its done, across programs, beside its forecast (VAN-3182). */
  readonly blockers?: StartView | undefined;
  readonly body: string;
  readonly moves: readonly MoveOption[];
  /** Its kind's states in order, and the one it stands in, for the track across the page's head. */
  readonly lifecycle: { readonly states: readonly { readonly id: string; readonly text: string; readonly class: Card['class']; /** Off the road to done: at rest, or set aside. */ readonly side?: true; /** The work type's inbox, where a request waits to be taken on (VAN-3071). */ readonly inbox?: true }[]; readonly at: string };
  /** Its notes, its agents' turns, and its history (item-notes.ts). */
  readonly talk: ItemTalk;
  /** The box that writes a note, for an author or the asker of their own request (VAN-3155 point 12), and whether an agent will read it, said before it is sent (VAN-5039). */
  readonly write?: NoteWrite | undefined;
  /** When the reader last opened the page before now. */
  readonly since?: string | undefined;
  /** `removable` when the reader may remove it (detach.ts). */
  readonly files: readonly (ItemFile & { readonly removable?: true })[];
  /** The file that is its showcase (VAN-3143), which opens inside Vantage rather than downloading. */
  readonly showcaseFile?: string | undefined;
  /** The mark on it that asks for a showcase, or that the reader may ask for one (VAN-3143). */
  readonly showcaseAsk?: { readonly asked?: { readonly audience?: string }; readonly may: boolean } | undefined;
  /** Whether the reader writes the workspace: notes and holds are theirs to make. */
  readonly author: boolean;
  /** A builder takes its kind, so its lines are met by commits first (VAN-3211). */
  readonly code?: true;
  /** For its asker, once the work their request became shipped: what they got (VAN-3211). */
  readonly got?: AskedGot | undefined;
  readonly held: boolean;
  /** Whether the reader watches it, to hear about it without holding it. */
  readonly watching: boolean;
  /** When the reader snoozed it, or it snoozed itself, until (VAN-3141). */
  readonly snoozed?: Snoozed | undefined;
  /** Where the kind's lifecycle is drawn; absent for one that follows the hub's shipped lifecycle. */
  readonly lifecycleUrl?: string | undefined;
  /** The shipped kind whose lifecycle it follows, when it draws none of its own. */
  readonly shipped?: BaseKind | undefined;
  /** For a proposal: whether a move to its accepted state is open to the reader. */
  readonly accepts?: boolean;
  /** What each key the page names opens, for the reader (VAN-0005). */
  readonly keys: KeyLinks;
  /** The releases, branches, and deployments that carried its commits (VAN-3059). */
  readonly evidence?: readonly EvidenceRow[];
  /** Approvals the reader's role would open that VAN-2031 bars, with why. */
  readonly barred?: readonly Barred[];
  /** How its kind flows. */
  readonly flowUrl?: string | undefined;
  /** The kinds its kind takes as parts; a person who writes it adds one of these. */
  readonly partKinds: readonly string[];
  /** For an item with parts: what under it can be worked now, what waits, and what is not shaped yet (VAN-0007). */
  readonly frontier?: Frontier | undefined;
  /** For a plan copies were stamped from: how long each step took across them (VAN-0007). */
  readonly steps?: Steps | undefined;
  /** For an open item with open parts: its run sheet, the head of its page (VAN-3181). */
  readonly run?: RunSheet | undefined;
  /** For the same item: its own schedule and its open parts, which its page groups (item-epic.ts). */
  readonly plan?: ItemPlan | undefined;
  /** The go that holds it, its own or one on an item above it, that the page leads with (VAN-3211). */
  readonly go?: GoLead | undefined;
  /** Where its own start stands before a builder has it (tracking/starting.ts). */
  readonly starting?: Starting | undefined;
  /** The plan it is in that nobody has run. */
  readonly draftPlan?: Named | undefined;
  /** Where it stands in started work that is held up (tracking/held-up.ts). */
  readonly heldUp?: HeldUp | undefined;
  /** The space's task list, for a person who writes it: they name a question the item waits on, and answer one on the frontier (VAN-0007). */
  readonly questionKind?: QuestionKind | undefined;
  /** For its owner, an open item that takes parts: Shape this hands it to their agents to chart, stamped with its event count (VAN-0007). */
  readonly chart?: number | undefined;
  /** Its owner handed it to their agents to chart, and no run has taken it since: the page says it waits, in place of Shape this. */
  readonly charting?: true | undefined;
  /** The item is owed to the reader and its kind takes proof: they may find a message that proves it (VAN-3207). */
  readonly findsProof?: true | undefined;
  /** For a person who writes an item with parts: Start one like this, and whether its space marks it a starter (VAN-0007). */
  readonly stamp?: { readonly starter: boolean } | undefined;
  /** The buttons its kind's rules put on it (VAN-3176), for an author. */
  readonly presses?: readonly { readonly id: string; readonly words: string; readonly name: string }[] | undefined;
  /** An agent's run holds it, so no move is open to the reader (tracking/fence.ts): `approves` when its written design waits on their yes once that ends. */
  readonly fenced?: { readonly approves: boolean } | undefined;
  /** Who an agent's live claim is for, when the reader may stop its run: `me`, or that person's address for an author (VAN-3080). */
  readonly stops?: string | undefined;
  /** Its scope as a person says it, from the scope tree: "Payments, a team". */
  readonly scopeText?: string | undefined;
  /** For an insight: the line that says what to do, the evidence, and its acts; what is for agents stays out (insight-view.ts). */
  readonly insight?: { readonly lead: string; readonly rest: string; readonly acts?: InsightActs | undefined } | undefined;
  /** For a goal: both parts over time and its owner's attestations, and whether the reader may attest it (VAN-3085, VAN-3105). */
  readonly goalPage?: Omit<GoalPage, 'author'> | undefined;
  /** For a person who writes it: the Sprout work of the step it stands in, where that step's work is a person's (VAN-5043). */
  readonly step?: StepJob | undefined;
  /** How it was weighed against its program's lines, when it was (VAN-3151). */
  readonly alignment?: Alignment | undefined;
  /** The agents that work it: its live run, its rounds, the templates it may be handed to, and its delegation (VAN-3065, ORC-0060). */
  readonly agents?: ItemAgents | undefined;
  /** What the reader's own run of it holds for them in its conversation (sprout/run-waits.ts). */
  readonly waits?: RunWaits | undefined;
  /** Start, for the owner, who may run it on an agent template or a machine of theirs (ORC-0077). */
  readonly start?: StartOffer | undefined;
  /** A builder takes this work, and the reader may start one on it (VAN-3211): anyone who may change an open item, never a module's own app. */
  readonly builds?: true | undefined;
  /** What to know before the reader starts it, and each way to start it (tracking/start.ts). */
  readonly ahead?: StartAhead | undefined;
  /** An agent of the hub's works on it now, so nobody else changes or starts it (tracking/lock.ts): why, how far it is, and whether the reader may end it. */
  readonly locked?: ItemLock | undefined;
  /** The reader's user id, to say a run's question waits on them. */
  readonly reader?: string | undefined;
  /** A move open to the reader, needing no note, that takes it to a done state: Mark done on the reader's move. */
  readonly doneTo?: string | undefined;
  /** For its owner, once it shipped: they may say what is wrong with it, one row for each problem (VAN-3135). */
  readonly feedback?: true | undefined;
  /** Its kind names features and a domain (VAN-3211), and whether the reader may set them from the page. */
  readonly placed?: { readonly edit: boolean } | undefined;
  /** Its kind's choice labels, in the kind's order, for a reader who may set them from the page (priority, size, horizon). */
  readonly choices?: readonly { readonly name: string; readonly title: string; readonly choices: readonly string[]; readonly several?: boolean; readonly hints?: Readonly<Record<string, string>> }[] | undefined;
  /** The teams the reader may split it between (VAN-3050); absent where it takes no parts or the reader may not write it. */
  readonly sharers?: readonly { readonly id: string; readonly name: string }[] | undefined;
  /** The tags its space keeps, each with when it applies (VAN-3219). */
  readonly tags?: readonly { readonly name: string; readonly hint: string }[] | undefined;
  /** The reader's address, so the page names them as you. */
  readonly me?: string | undefined;
  /** It is a request that waits on it: its asker's group is checked against the program before an accept (VAN-3155). */
  readonly weighs?: true | undefined;
  /** It stands in its work type's inbox and was asked by someone who does not write its space: its card asks whether to do it (VAN-3214). */
  readonly incoming?: true | undefined;
  /** Whose yes a request still waits for, in whole sentences. */
  readonly approval?: string | undefined;
  /** The person who moves it next, when that is not the reader, by name, and whether their move checks the work. */
  readonly mover?: { readonly name: string; readonly checks: boolean } | undefined;
  /** Its kind is a task: one act, started and done, with no decision whether to take it on. */
  readonly task?: true | undefined;
  /** The shipped kind its kind is built on. */
  readonly root?: string | undefined;
  /** An open request as its desk meets it: who to answer, and what waits on them. */
  readonly desk?: DeskFacts | undefined;
  /** For a started item whose move is its person's: each item it waits on that the reader moves next (go-stands.ts). */
  /** The reader's own comment it was filed for (VAN-5068). */
  readonly from?: CommentShown | undefined;
  readonly yourSteps?: readonly { readonly key: string; readonly title: string; readonly url: string }[] | undefined;
}

