/**
 * The one tool an agent acts on tracked items with (VAN-5001):
 * move, hold, release, place, note, attach, and link, many in one call. Reading an
 * item, listing a kind, and changing an item's title, labels, or body are
 * the five verbs. Each action commits alone and answers one line. The door
 * makes the key that keeps a resent action from landing twice; a model
 * never writes one.
 */
import { CAPTION_MAX, RUN_TEXT_MAX, RUN_TEXT_RULE, tooLongError, WRITTEN_TITLE_MAX, WRITTEN_TITLE_RULE } from '@vantage/model/too-long';
import { z } from 'zod';
import { GRANT_ACTS, NOT_A_STEP, STEP_LINE_MAX, STEP_NEEDS, STEPS_MAX, StepCheckSchema, StepWatchSchema } from './steps.ts';
import { CHOICE_LINE_MAX, DETAIL_MAX, HEADER_MAX, QuestionFieldsSchema, WHY_MAX } from './ask-fields.ts';

const link = z.object({
  rel: z.enum(['came-from', 'part-of', 'waits-on', 'toward', 'relates', 'duplicates', 'threatens', 'became', 'follows', 'box', 'view', 'decision', 'proof', 'adds', 'changes', 'retires', 'about']),
  target: z.string().describe('An item (VAN-3), workspace/document#box-or-view, or a record (SHOP-2001). about: a thing in the catalog, as a bound box names it, <connector>:<entity> (catalog:sw_service:github/acme/shop). proof: an item, a box a connector should see, or a commit with no Work trailer, commit:<host/owner/name>@<sha> (the git connector checks it on its next run and links it with its landing time), or the release pipeline of a commit, pipeline:<host/owner/name>@<sha> (linked, and done proof, once a green pipeline passed release-damnit verify for it). toward: a milestone or a goal. part-of: a parent; a goal sits under a goal in any space, and under several, each with its share. relates and duplicates: another item. From a risk, threatens: an item or a milestone; became: the item or incident:<id> it turned into. From a goal, follows: the goal of an earlier year it carries on. waits-on, proof, relates, duplicates, came-from: also a ticket in another tracker, ticket:<connector>#<key>. waits-on: also a run in the catalog, run:<catalog>#<id> (guide#waiting-on-a-run), or a proposed record (SHOP-2001), until it is ruled (guide#waiting-on-a-record)'),
  share: z.number().min(0).max(100).optional().describe('part-of from a goal to a goal only: its share of that parent, 0 to 100; the parent rolls up its children by share. Linking the same parent again changes it'),
  why: z.string().max(200).optional().describe('waits-on only: one line that says why the item must wait, kept on the link and shown on the plan'),
});

/** The one shape a task takes, as every refusal of one names it. */
export const TASK_SHAPE = `{"task": {"steps": [{"title": "what the person does", "needs": "${STEP_NEEDS.join('" | "')}", "because": "why no tool can do it, with body, sign-in, or human", "blocks": the number of the Done when line it blocks, "check": {"hub": "an address here", "has" | "lacks": "words", "found": "what a pass means"} | {"connector": "name", "path"?: "/x", "read": "$.path", "pass": [values], "found": "..."} | {"catalog": "kind/key", "read": "$.path", "pass": [values], "found": "..."} | {"tool": "a shelf tool", "read": "$.path", "pass": [values], "found": "..."}, "unseen"?: "why no machine can see it, in place of check", "verify": "with unseen: what you run yourself after they did it, and what it must show", "watch"?: ["what they will change, with unseen"], "body": "where to do it and how, in steps the person follows; with needs body, sign-in, or human", "act"?: "an act to grant"}], "to"?: "who", "late"?: "why"}}`;

const TASK_FIELDS = z
  .object({
      steps: z
        .array(
          z
            .object({
                title: z.string().max(WRITTEN_TITLE_MAX, tooLongError('step', WRITTEN_TITLE_RULE)).describe('The step, as what the person does: "Run the setup script elevated on the build host"'),
                body: z.string().optional().describe('Where to do it and how, in steps the person follows, for a person who opens the card cold. Needed with needs body, sign-in, or human: the title is only its heading'),
                needs: z.enum(STEP_NEEDS).describe('Which presence only the person can give (ORC-2007): body (they must be somewhere or handle something: plug in a key, sign a paper, press a device), sign-in (their own sign-in, passkey, or account in another system, with no tool that acts as them there), secret (a password, token, or key only they hold: they type it on the card, the hub keeps it outside the item for a short time, and the answer names where you read it as them; never put a value or a command that carries one in the step), human (another person must do or agree to it, such as a vendor or a manager outside the hub), or act (an act the hub keeps for people, such as a fold or publishing a status edition). An act a machine can do that needs only their yes is never a step: ask for the run of the Orrery action that does it, or with none, ask a yes question. A fact they hold is never a step: ask with fields. A step whose act is to test, compare, review, or judge is refused: run it yourself, and what it shows is your proof'),
                because: z.string().min(1).max(STEP_LINE_MAX).optional().describe('With needs body, sign-in, or human, required: why no tool can do the act, in one line said to the person as you: "The supplier\'s site lets only you in, with your own sign-in."'),
                blocks: z.number().int().min(1).max(50).describe("The number of the item's open Done when line this step blocks (1 for the first). A step that blocks none is refused: leave it out, and say in your closing report it can be started later (VAN-3188 point 6)"),
                act: z.enum(GRANT_ACTS).optional().describe('With needs act, when the hub refused you an act a person may grant their agents (the refusal names it): its card then offers "Let my agents do this", and once granted you take it yourself'),
                check: StepCheckSchema.optional().describe('How the hub tells the step is done by itself, so the person is never asked whether they did it (VAN-3188): one place to look, and what done reads as there. The hub looks when the card is made, each time its person opens it, when the thing changes, and on its own clock; a pass ends the step and tells you. Check what the step is for, not the act. Every step carries one, or unseen. A secret step and a step with act need neither: the hub sees those end. Send the same step again with a check to give an open step one'),
                unseen: z.string().min(1).max(STEP_LINE_MAX).optional().describe('In place of check, only when no machine can see whether the step is done: why, in one line. It sits folded under "For the agent". Their press then ends the step, and proves nothing: verify says what you run next'),
                verify: z.string().min(1).max(STEP_LINE_MAX).optional().describe('With unseen, required (VAN-3188): what you run yourself once they have done it, and what it must show, in one line: "Sign in with the new token and read one report." You run it when you hear the press, and tick the line with what it showed. A step with nothing to run after it asks the person to check your work, and is refused'),
                watch: StepWatchSchema.optional().describe("With unseen: what the person will change, each by the address its own system gives it, such as a secret's URL. No value is read there. The estate's report that one changed shows on the row with when, so the person never presses from memory, and it wakes the run that waits on the step: try what the step was for, and when it works, end the step yourself (withdraw with done: true)"),
              })
            .strict(),
        )
        .min(1)
        .max(STEPS_MAX)
        .describe('Every step this job needs from the person, all at once, at the start of the job: work out each one before you send any, so they meet one card with a button for each, never one step each time you stop'),
      to: z.string().optional().describe('Who does them: an email, or team:<slug>; else whoever a question on the item would ask'),
      late: z.string().max(300).optional().describe('Needed when your run already asked this person for steps on this item and they did them: why this step could not be known at the start. It shows on the card'),
  })
  .strict();

/**
 * A task the shape refuses gets one refusal that names every fault and the
 * shape that passes, never one line for each fault with no shape.
 */
const TASK = z
  .preprocess((input, ctx) => {
    const parsed = TASK_FIELDS.safeParse(input);
    if (!parsed.success) {
      const faults = parsed.error.issues.map((i) => `${['task', ...i.path].join('.')}: ${i.message}`).join('; ');
      // A need that is no presence is a wish for another path, so the refusal names the path (ORC-2007).
      const path = parsed.error.issues.some((i) => i.path.at(-1) === 'needs') ? ` ${NOT_A_STEP}.` : '';
      ctx.addIssue({ code: 'custom', message: `the task is refused (${faults}).${path} A task is ${TASK_SHAPE}` });
    }
    return input;
  }, TASK_FIELDS)
  .optional()
  .describe("Steps only a person can do with their own body, sign-in, or secret, or that need another human (VAN-3188, ORC-2007): puts them on the item as one card, a row for each. An act a machine can do is never a step: it is an approval (an Orrery action's run, or a yes question), and a fact is a question with fields. It files no item: the steps are on the work they block, and the item waits on them. Each step says how the hub can tell it is done (check), and the hub looks by itself and ends it; a person is asked to say they did it only where no machine can see (unseen), and then you prove it with what verify says. A person never checks, tests, or compares work. A question asks for words; a step asks for an act. Never both for one wish");

const action = {
  item: z.string().optional().describe('The item: its key (VAN-12), or its kind and your own key (VAN:forms/1842). Every action names one, except a command, an undo, or a stand'),
  command: z
    .string()
    .max(2000)
    .optional()
    .describe('In place of item: a query, |, and a change, applied to each item the query found (guide#queries): "kind: shop/work/bugs state: todo label: area=api | label: size=M". A change is move (with note), note, label name=value, tag (a word adds a tag, -word takes one off), owner, scope, parent, plan, delegate, watch, hold, release, discard (with note), or restore (on a query with is: discarded); each is its own event through the gate, at most 50 items a call, and the answer names the command for the next 50. It never reports done on a kind its proof moves'),
  move: z.string().optional().describe('The state to move to, with the labels and owner to save as it moves. A refusal names the moves open to you, and what each needs'),
  kind: z.string().min(1).optional().describe("Make the item another kind, by the kind's address (shop/work/bugs): it stands in the same state there, or the first of its class. In its own space its key stands; a kind of another space you write moves the item there with its history and links, under a new key, and the old key still finds it"),
  title: z.string().min(1).max(400).optional().describe("A new title. One a newcomer would not follow is reworded by the hub, and the answer says how"),
  labels: z.record(z.string(), z.string()).optional().describe('Labels to set, by name: {"size": "M"}; none clears one. Labels it does not name stay'),
  owner: z.string().optional().describe('Who answers for it: me, a person by email, or team:<slug>; none leaves it with nobody'),
  note: z.string().optional().describe("A note. Alone, it is for whoever works the item next, and people see it folded, unless it answers someone (reply_to), is public, or says reader: person; with move or measure, the note it carries; with start, what your person said to do, in their words, kept on the item's go. On a decision record, a note alone is a comment on it"),
  from: z.string().max(2000, tooLongError('link', 'a note\'s from is at most 2000 characters')).optional().describe('With a note alone: the link to where it came from (a journal day, a page); the item shows the newest note from each place'),
  to: z.string().max(120).optional().describe('With a note alone: run addresses it to the run that works the item now, which hears it on its next beat and takes it as a steer; or a run by its id'),
  audience: z.enum(['team', 'public']).optional().describe('With a note, or a move of a request that carries one: who reads it (VAN-3155). public: its asker and whoever reads the request read it as a reply; team, as it is when left out: its team alone. Never put a team fact in a public note'),
  draft: z.literal(true).optional().describe('With a note alone on a request: the note is a reply to whoever asked, kept as a draft its team reads. A person changes it, sends it, or throws it away, on the page; no agent sends one (guide#draft-replies). Where someone outside the organization asked, a public note of yours becomes a draft by itself'),
  answer_from: z
    .array(z.object({ page: z.string().min(1).max(500).describe('The help page, by its address: shop/help/pages/keys.md'), quote: z.string().min(1).max(600).describe('The words on that page that answer it, exactly as they stand there') }).strict())
    .min(1)
    .max(3)
    .optional()
    .describe('With a note alone on a question whose type answers from the help pages (guide#answers-from-the-help-pages): the note is the public answer, and these are the help pages it rests on, each with its quote. The hub reads each page as the person who asked may, refuses a quote the page does not hold, links each page under the note, asks them whether it solved it, and leaves the request in the queue for a person. One answer for a request, ever. When no help page answers, write no public note'),
  reader: z.enum(['person', 'agent']).optional().describe('With a note alone: who it is for. person: something its people should know, in words a person who saw none of the work can follow; the cold reader reads it first. agent, as it is when left out: what the next worker needs, such as files, commands, and what you tried'),
  files: z.array(z.string().max(64)).max(50).optional().describe('With a note alone: the ids of files on the item the note speaks of, as vantage_read VAN-12#files shows them; whoever reads the note reads them'),
  send_to: z.array(z.string().min(3).max(320)).min(1).max(10).optional().describe('With a note alone on a request: the email addresses of people outside it, such as another team, each of whom gets the note by mail with the title alone. What they answer joins its thread, for the team. You may send to people who sign in to this hub; to anyone else, leave the note for the team, and a person sends it from the page'),
  reply_to: z.number().int().min(1).optional().describe('With a note alone: the note or question it answers, by the id vantage_read VAN-12#notes shows. It joins that thread, and the people in it are told'),
  replaces: z.number().int().min(1).optional().describe('With a note alone: the earlier note whose place it takes, by its id. Use it when you say the same thing again with newer facts: the page keeps one note, and the history both'),
  private: z.boolean().optional().describe("A request's asker alone: true keeps it to them and its team, false lets everyone who may file there read its public view, where its type is open"),
  measure: z.number().optional().describe("A goal's value now (VAN-3085), with a note that says why; only a measure sets its current. A goal whose measure reads a source takes its value from there"),
  checkpoint: z
    .object({ id: z.string().min(1).max(40).describe("The checkpoint's id, as the pack names it"), round: z.string().max(10).optional().describe('Its year, or the Monday of its week; this one when absent'), fields: z.record(z.string(), z.string()).describe('Drafted fields by id, each with its words') })
    .strict()
    .optional()
    .describe("Keep drafted fields of a round of a goal's checkpoint (VAN-3161), for the goal's owner: read the fields at <their space>#goals.<checkpoint>. A job's words are a draft and never take the place of words the owner wrote; only the owner marks a round sent"),
  revision: z.string().optional().describe('With move: the content revision the move is about'),
  on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe('With a report-done move only: the day the work was done, YYYY-MM-DD, no later than today. It is your attestation, shown as attested, and never proof; for work a commit did, link the commit as proof instead'),
  hold: z.string().optional().describe('me, or a person by email'),
  release: z.string().optional().describe('me, or a person by email'),
  abort: z.string().min(1).max(4000).optional().describe("Abort the agent run that holds the item, with why (VAN-3064): while a run's claim is live, no other run writes to it and no person moves it until it is aborted. The person the claim is for, or an author of the item"),
  link: link.optional(),
  unlink: link.optional(),
  place: z
    .union([z.enum(['first', 'last']), z.object({ before: z.string() }).strict(), z.object({ after: z.string() }).strict()])
    .optional()
    .describe('Put the item in order among its kind in its horizon: first, last, or beside another item there. With plan, its place in that plan'),
  plan: z.string().min(1).max(200).optional().describe('Put the item in a plan, by the plan\'s key or name, last unless place says where; none takes it out, to the backlog. A plan is a set of work in the order a person gave (guide#plans). Only when your person asks; a running plan takes work only from its owner\'s own hand'),
  claim: z.union([z.boolean(), z.number().int().min(1).max(240)]).optional().describe('Take the item. On a laptop the claim lasts while your session beats; with no bridge, for a while (true: 20 minutes, or a number of minutes), and any call you make on it renews it'),
  handout: z
    .object({
      name: z.string().max(80, tooLongError('name', `a handout's name is at most 80 characters`)).optional().describe('A short name for what this run was handed, shown on its lane'),
      words: z.string().max(2000, tooLongError('handout', `a handout's words are at most 2000 characters`)).describe('What the run was handed, in the words it was given'),
      items: z.array(z.string()).max(50).optional().describe('The items it named, by key'),
      query: z.string().max(2000, tooLongError('query', `a handout's query is at most 2000 characters`)).optional().describe('The item query it named, in place of items'),
      by: z.string().optional().describe('Who handed it out: me (the default) or a person by email'),
      from: z.string().max(200).optional().describe('The run that handed it out, when another agent did'),
    })
    .strict()
    .optional()
    .describe("With claim: what this run was handed (guide#runs). Send it with the run's first claim; it is a field of the run, read at runs/<run>, and each item still ships alone"),
  estimate: z.number().int().min(1).max(10080).optional().describe("With claim: the agent work, in minutes and without its waits, you told your person this sitting would take (VAN-3124). The hub scores it against the minutes the agent worked; <KIND>#sizes reads the score. Send the number you said, never one made up after"),
  began: z.string().min(1).max(40).optional().describe("With claim, for work this session did before it had an item (VAN-3169): when the work started. turn: when your person last wrote; session: when the session opened; or an instant, 2026-11-29T15:04:00Z, no earlier than the session's start. Leave it out for work that starts now"),
  renew: z.boolean().optional().describe('Keep your claim; the laptop does this for you while you work'),
  finish: z
    .object({
      move: z.string().optional().describe('The state to move to as the run ends'),
      summary: z.string().max(RUN_TEXT_MAX, tooLongError('summary', RUN_TEXT_RULE)).describe('What the run did, for a person on a phone: at most 400 characters, small words, one fact per sentence (guide#writing-for-a-person)'),
      proof: z.array(z.string()).optional().describe('Where the work can be checked: commits, releases, links, items'),
      handoff: z.string().max(RUN_TEXT_MAX, tooLongError('handoff note', RUN_TEXT_RULE)).optional().describe('What the next run must know, at most 400 characters'),
      seconds: z.number().optional(),
      ended: z.string().min(1).max(40).optional().describe('For work your claim said began before it (VAN-3169): when the work was over. turn: when your person last wrote; or an instant, 2026-11-29T16:30:00Z. Leave it out for work that ends now'),
      cost: z.object({ amount: z.number(), currency: z.string(), tokens: z.number().optional() }).optional().describe('What the run cost, as its runtime reported it'),
    })
    .optional()
    .describe('End the run in one action: its record, its move, and letting the item go'),
  ask: z.string().optional().describe('A question for a person, on any item in any state; it moves nothing, and the item waits on that person until they answer. At most 600 characters of Markdown: the ask in bold with its link by name, what it does, its risk and undo, and what follows, in short paragraphs (guide#writing-for-a-person). Write it for a person back from a month away, who saw none of the work. A cold reader reads every word of an ask first: one it cannot follow comes back to you once with what it took you to mean, and after that the hub says it plainly for you (VAN-0014)'),
  header: z.string().max(HEADER_MAX, tooLongError('header', `a question's header is at most ${HEADER_MAX} characters`)).optional().describe('With ask, required: the card\'s title, one plain line that says what this is about, such as "Retire the copy?" or "Graft needs a change before this can be fixed"'),
  why: z.string().max(WHY_MAX, tooLongError('why', `a question's why is at most ${WHY_MAX} characters`)).optional().describe('With ask, required: what led here, in one to three short sentences, the first words the person reads: what is wrong or what is at stake for them, and what each thing you name is (VAN-0014). Never counts of the work, and never the question said again. With area: why it moves, kept with who moved it'),
  stuck: z.string().max(200, tooLongError('stuck', 'what stays stuck is one line of at most 200 characters')).optional().describe('With ask: what stays stuck while they do not answer, in one line, such as "With no answer, this work waits and the leak stays open." Required with work and with asks yes. Left out, the card says this work waits'),
  detail: z.string().max(DETAIL_MAX, tooLongError('detail', `the detail of an ask is at most ${DETAIL_MAX} characters`)).optional().describe('With ask: what only the agent who works it next needs, such as the file, the commands, and how it gets checked. The card keeps it folded under "For the agent", and a Start card puts it in the new item. Never put a file, a command, or a commit in the words above'),
  choices: z
    .array(
      z.object({
        label: z.string().max(120, tooLongError('choice', 'a choice\'s label is at most 120 characters')).describe('What the person picks, in a few words'),
        line: z.string().max(CHOICE_LINE_MAX, tooLongError('choice line', `a choice's line is at most ${CHOICE_LINE_MAX} characters`)).describe('What this choice does and what it costs, in one line'),
        pick: z.boolean().optional().describe('true marks the choice you would pick; exactly one, unless multi'),
        because: z.string().max(CHOICE_LINE_MAX, tooLongError('because', `a pick's because is one line of at most ${CHOICE_LINE_MAX} characters`)).optional().describe('On your pick, required: why you pick it, in one line'),
      }),
    )
    .min(1)
    .max(8)
    .optional()
    .describe('With ask: the choices a person picks from, each with a label and a line, your pick marked with its because; they may always answer in words instead. At least two, save a yes or a Start card, which has one: the act. Never one that only says nothing happens, such as "Not now" or "Leave it": a person who wants nothing answers nothing, and stuck says what that leaves. Choices are the norm: send them whenever the answers can be listed, as people, items, dates, and yes or no can (VAN-3142, VAN-3147, VAN-0014)'),
  multi: z.boolean().optional().describe('With choices: true lets the person pick several'),
  words: z.boolean().optional().describe('With ask, in place of choices: true only when the answer is a fact nobody but the person holds, such as a number; a question whose answers can be listed sends choices'),
  fields: QuestionFieldsSchema.optional().describe('With ask and asks yours, in place of choices and words: the values a fact only the person holds is given as, when you will write them somewhere, such as the recipients a report setting needs (ORC-2007). One card takes every value and their yes together: sending them is the approval, so never ask again before you write them. The answer comes back with values by name; write each where it belongs yourself, never as a step for them'),
  send: z.string().max(120).optional().describe('With fields: the send button\'s words, which say what sending agrees to: "Save the recipients"'),
  asks: z.enum(['ruling', 'choice', 'yours', 'yes']).optional().describe('With ask, required: which of the only four things you may ask a person (VAN-3186, ORC-2007). "ruling": the work clashes with a decision record or an item, named by its key in the question; a better way than the Decision of a record is never asked first: file it as a challenge (guide#challenging-a-record), keep working to the record, and ask, with the link of the challenge, only when the work would be thrown away if it wins. "choice": two answers are each the best, sent as choices. "yours": a fact only the person holds, answered in words, or with fields when you will write the values somewhere. "yes": their yes to an act you can do and a rule keeps the choice of for them (a ban such as "never turn on a production flag" means this, never that they do it): when an Orrery action does the act, ask for its run instead (run_action), and its approval goes to them; with none, ask here with the act as the one choice, naming what it changes and its undo, and stuck for what goes on until they say yes, then do it yourself on their yes. a step only they can do with their own body or sign-in is never an ask, send it with task; work this item cannot go on without, which another job owes, is a Start card, send it with work. Never ask leave to start, to go on, or to take the next part; never ask where an item is filed, which epic it serves, who owns it, or whether agents take it: pick, note your pick, and go on. With one clear pick, build it and note why'),
  work: z
    .object({
      title: z.string().max(200).describe("The new item's title, as its list would show it"),
      done: z.array(z.string().max(200)).min(1).max(12).describe('Its "done when" lines: what is true once it is done, each a line a person can check'),
      template: z.string().max(64).optional().describe('The agent template that makes it, by name, such as deck-writer; leave out to start it where its person runs new work'),
    })
    .optional()
    .describe("With ask and why, in place of asks: a Start card (guide#start-cards). Send it when this item cannot go on without work that belongs to another job, such as a change in another repository your sandbox cannot reach. It files nothing: the card sits on this item, and its person may change the lines, then press Start, which files the item, makes this one wait on it, and starts it, now or on a day they pick. Send its header, why, and ask as on any question: why says what is wrong and for whom, the ask says what was done and what is left. Send stuck, required: what stays broken or blocked until they start it, in one line; the card says it, and leaving it is never a choice. Send choices to say in your own words what starting does: exactly one, your pick; left out, the card says it plainly. Put how the work is done in detail. Claim this item first, so your session is the one that waits and resumes once the new work is done. An agent working alone may raise one (VAN-3201)"),
  reword: z.union([z.literal(true), z.string().min(1).max(64)]).optional().describe("With ask: true rewords the newest open question your side asked (or the hub asked on an item your person owns) in place, with the new words and shape; it keeps whom it asks and the run that waits on it. Never withdraw and ask again"),
  explain: z.union([z.boolean(), z.string().min(1).max(200)]).optional().describe("With ask: true when your person pressed Explain on a card you wrote (the hub tells you). The ask is the explanation, 1200 characters at most: what this is, what happened since they last acted on the item, and what each answer does, for a person back from a month away. It shows on the card; the question stays open and you keep waiting (VAN-0014). On a card of steps, name one step by its title or its id in place of true: the ask is why that step is still needed, in a line or two, and it shows on the step's row. A step no longer needed is never explained: withdraw it with the reason"),
  withdraw: z.object({ note: z.string().describe('Why: the fact that settled the question, or that it was asked in error'), question: z.string().max(200).optional().describe("Which open question or step, by its title or its id; else the newest your side asked"), done: z.boolean().optional().describe('On a step: true when you tried what the step was for and it works, so the step is done. The note is what you saw, as a sentence its person reads: "The report signed in with the new token." The step ends as found done, never as taken back') }).optional().describe("Take back an open question, or one step of a card, your side asked and no longer needs. To replace a step, withdraw it by its title, then send the new steps with task. Why: the fact that settles it landed, or it was asked in error. It answers nothing; only the person asked answers. You may withdraw a question you or your person's agents asked, or one the hub asked on an item your person owns"),
  task: TASK,
  delegate: z.union([z.boolean(), z.string().min(1)]).optional().describe("The owner hands the item to agents: true for any agent acting for the owner, an agent's id or name for that one, the name of an agent template the item offers (<KEY>#templates) for that template's agent, false takes it back. Only a delegated item is in the agent queue"),
  start: z.union([z.literal(true), z.literal('anyway'), z.object({ on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), plan: z.string().min(1).max(64).optional() }).strict()]).optional().describe("Start the item now when your person tells you to (VAN-3211): first in line in its running plan, else on its own; the item keeps who started it, when, and their words (note), and the hub starts a builder on it as the builder and spend limits let it. An epic is never a builder's: a start on one starts each of its open parts that waits on nothing, each with a builder of its own. A start with a warning open (it waits on work outside its plan, a builder is on another part of its parent, its plan is over) is refused with each warning and its fixes: tell your person, and send anyway only on their word. An agent working by itself never starts anyway. {on: a day} puts it off to that day in place of starting it, when your person says so: it goes in their plan for the day, which is checked that morning and then starts by itself; plan names another plan that starts that day, or new, only on their word (guide#plans-that-start-by-themselves)"),
  workout: z.literal(true).optional().describe("On a plan, on your person's word: work its waits and its order out again (VAN-3211). The hub writes the waits its work shows and orders a draft, and the space's planner job reads it once more. What a person set stays. Never an agent working by itself"),
  accept: z.union([z.literal(true), z.array(z.string()).min(1).max(50)]).optional().describe("A proposal's owner accepts it: true for every change, or the change ids to accept; each lands as its own event naming the proposal. Never an agent; decline with move declined and a note. With a decision record as the item, its ruler accepts what waits on it (a proposed record, a revision, a move) with true, or declines it with move declined and a note; an agent only where the record's ruling policy says agents: true; elsewhere it suggests the ruling"),
  undo: z
    .object({
      run: z.string().max(100).describe('The run whose changes to take back, as runs/<run> names it'),
      positions: z.array(z.number().int().min(1)).max(200).optional().describe("Only these of its changes, by the position the preview names; one someone changed since is undone only when named here"),
      preview: z.boolean().optional().describe('Say what the undo would do, and change nothing'),
    })
    .strict()
    .optional()
    .describe("In place of item: take back what a run changed, each change a new event that reverses it (guide#routines). A person's act, never an agent's. Preview first"),
  stand: z
    .object({ scope: z.string().min(1).max(200).describe('The program, by its scope id (vantage_outline scopes)') })
    .strict()
    .optional()
    .describe("In place of item, on your person's word only: this conversation stands for a program (ORC-1025). Work they start for it in a browser wakes this conversation, which opens the worker. One for each person and program; naming another replaces it. Only a conversation on their own machine"),
  area: z.union([z.string().min(1).max(40), z.literal(false)]).optional().describe("Move it into an area of its space by the area's name (Legal, Security), or false back out to the space (VAN-2033). It keeps its key; the area's people read it from then on. Only the area's steward moves one out, with why. A thing stays in its space unless it surely must be hidden (VAN-2040): read the area's definition first (vantage_workspaces action area, slug its space), and name what the item is with as. Everyone is the one area the whole organization reads: a move into it says why, takes no as, and any author of the space takes the item back"),
  as: z.string().min(1).max(30).optional().describe("With area: what the item is, one of the kinds the area's definition holds (VAN-2040); a move into an area without one is refused with the definition. Not for Everyone"),
  watch: z.boolean().optional().describe('true watches the item for your person: they hear its questions, answers, due dates, and lapsed runs without holding it; false stops'),
  join: z.union([z.literal(true), z.string().min(3).max(254)]).optional().describe('On a request (VAN-3155): true makes your person one of its askers, in place of filing the same thing again; an email adds that person, who may file there. An asker follows it, writes on it, and hears each step'),
  snooze: z.union([z.string().min(1).max(40), z.literal(false)]).optional().describe("Take it off your person's own Inbox and lists until a choice of its space (Later today, Tomorrow, Next week) or a day YYYY-MM-DD; a question, a task, a mention, a stopped run, or going overdue brings it back sooner. false brings it back now (VAN-3141)"),
  discard: z
    .object({
      note: z.string().describe('Why it was a mistake'),
      to: z.string().optional().describe('The item that replaced it, by key'),
      dryRun: z.boolean().optional().describe('Say what it would hide and what blocks it, and change nothing'),
    })
    .strict()
    .optional()
    .describe("Discard a closed item made by mistake (guide#discarding-an-item): kept whole and read only, out of every list, count, rollup, and view; its key answers one line. Its owner, its kind's space owner, or an org admin, in a session; never a background run. Refused only while a live item needs it; a citation is history, never blocks, and reads as the pointer. Dry run first: it names what cites it"),
  restore: z.object({ note: z.string().optional() }).strict().optional().describe('Bring a discarded item back as it was'),
  detach: z
    .object({
      file: z.string().min(1).max(200).describe("The file, by its id or its name (vantage_read <KEY>#files lists them); a name two files share is refused with their ids"),
      note: z.string().min(1).describe('Why it goes, kept in the history'),
    })
    .strict()
    .optional()
    .describe("Remove a file from the item (guide#removing-a-file): its bytes are deleted from storage, not hidden, and the history keeps one line, who removed which file name, when, and why. A Done when tick it proved opens again, and a showcase it was the page of is taken away. The person who attached it, the item's owner, its kind's space owner, or an org admin, or their agent in a session they started; never a background run"),
  holds: z
    .object({
      note: z.string().optional().describe('Why it still holds'),
      change: z.string().optional().describe('Judge only the thing that moved by this name, as #footing names it'),
      version: z.string().optional().describe("With change: the version you read, as a recheck run's trigger names it; refused when it moved again since"),
    })
    .strict()
    .optional()
    .describe("A stale item still holds as approved (VAN-3111): what moved under it is judged at the version it has now, and the queue offers it again. To say it does not, move it back to be shaped with a note. Read what moved first: vantage_read VAN-12#footing"),
  showcase: z
    .union([
      z.literal(false),
      z
        .object({
          file: z.string().optional().describe('The page: one HTML file attached to the item, by its file name; attach it in an action before this one, in the same call'),
          sentence: z.string().optional().describe("With file: the page's first sentence, one line that says what shipped, for the list and for search"),
          none: z.string().optional().describe('Why the item gets no page'),
          ask: z.string().optional().describe('Mark the item, done or not, so its builder makes the page when it is done: who the page is for, or "" when your person named nobody. Only when your person says so'),
          unask: z.boolean().optional().describe('true takes that mark off'),
        })
        .strict(),
    ])
    .optional()
    .describe("A done item's showcase (VAN-3143): the one page that shows people who were not there what shipped. Give file and sentence for the page, or none with why; or ask, when your person wants one (guide#a-showcase-on-request). false takes a page away, and only a person does that. A person's page is never replaced by a job's"),
  tick: z
    .object({
      criterion: z.union([z.number().int().min(1), z.string()]).describe("Its place in the item's Done when, from 1, or its words; vantage_read VAN-12#criteria lists them"),
      commit: z.string().optional().describe('Evidence: the SHA, or repository@sha, that met it'),
      check: z.string().optional().describe('Evidence: the check that showed it, a name or a link'),
      note: z.string().optional().describe('Evidence: how it was met; with open, why it is open again'),
      picture: z.string().optional().describe('Evidence: a picture of it attached to the item, by its file name; attach it in an action before this one, in the same call. A (picture) line takes only this'),
      open: z.boolean().optional().describe('true takes the tick back'),
    })
    .strict()
    .optional()
    .describe("A criterion of the item's Done when is met (VAN-0007), with one piece of evidence: commit, check, or note. Tick each as you meet it; a pass with one still open needs a note that says why"),
  promote: z
    .object({
      criterion: z.union([z.number().int().min(1), z.string()]).describe("Its place in the item's Done when, from 1, or its words"),
      kind: z.string().optional().describe("The part's kind, by its address (shop/work/bugs), when the item's kind takes more than one"),
    })
    .strict()
    .optional()
    .describe("Make an open criterion of the item's Done when a part of it (VAN-0007): a new item under it, the criterion's words its title, and the line leaves the list"),
  demote: z
    .object({ note: z.string().optional().describe('Why it is no work of its own') })
    .strict()
    .optional()
    .describe("Fold a part with no work of its own (not started, never run or held, no proof, no parts) into its parent: its title becomes the last criterion of the parent's Done when, and it is dropped"),
  split: z
    .object({
      into: z
        .array(
          z
            .object({
              title: z.string().min(1).max(400),
              body: z.string().optional().describe('What this piece is, with its own Done when'),
              labels: z.record(z.string(), z.union([z.string().min(1), z.number()])).optional(),
              links: z.array(z.object({ rel: z.string(), target: z.string() }).strict()).optional().describe('The links of the item this piece keeps: its decisions, boxes, and waits, as #links names them'),
            })
            .strict(),
        )
        .min(2)
        .max(10),
      note: z.string().optional().describe('Why it splits'),
    })
    .strict()
    .optional()
    .describe('Split an open item into 2 to 10 new items of its kind (VAN-0007): each sits under its parent, is marked split from it with the links you chose, and starts as new work, so approved work is approved again. The item is dropped. Move its open parts first'),
  merge: z
    .object({
      into: z.string().describe('The open item of the same kind that takes it in'),
      note: z.string().optional().describe('Why they are one piece of work'),
    })
    .strict()
    .optional()
    .describe('Merge the item into another (VAN-0007): its notes and links carry over, and it is dropped with a duplicates link to the one that took it in. A kept item that was approved goes back to be shaped, to be approved again'),
  stamp: z
    .object({
      start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("The new plan's first date: the plan's earliest date moves here, and every date with it"),
      end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Or its last date: the plan's latest date moves here, and every date with it"),
      title: z.string().min(1).max(400).optional().describe("The new plan's title, in place of the item's"),
    })
    .strict()
    .optional()
    .describe('Start one like this (VAN-0007): a new plan like an item with parts, the item and every part under it, with their titles, bodies and criteria, labels, owners, and the waits among them; no history, notes, proof, or state. It links back to the plan it came from, and the answer names the new keys'),
  starter: z.boolean().optional().describe("true marks an item with parts a starter of its space, listed where people add work; false takes the mark off"),
  note_edit: z
    .object({
      id: z.number().int().min(1).describe('The note, by the id vantage_read VAN-12#notes shows'),
      text: z.string().optional().describe('Its new words, whole'),
      audience: z.enum(['team', 'public']).optional().describe('On a request: who reads it from now on. The asker\'s own words and the answer they were given stay public'),
    })
    .strict()
    .optional()
    .describe("Change a note's words, or who reads it: its author, the item's owner, or a space owner. The history keeps what it said before. Fix a wrong note here; never add a correction note"),
  note_retract: z
    .object({
      id: z.number().int().min(1).describe('The note, by the id vantage_read VAN-12#notes shows'),
      reason: z.string().optional().describe('Why it goes'),
    })
    .strict()
    .optional()
    .describe('Take a note back, by the people who may edit it: it leaves the notes, the item page, and every count, and its history line stays'),
  note_settle: z
    .object({
      id: z.number().int().min(1).describe('A note of the thread, by the id vantage_read VAN-12#notes shows'),
      outcome: z.string().min(1).max(300).describe('What came of it, in one line a newcomer follows: it stays on the page as what was decided or done'),
    })
    .strict()
    .optional()
    .describe('Settle a note and its answers, once nothing about it is open. A question to a person is settled by their answer, never here'),
  note_reopen: z
    .object({ id: z.number().int().min(1).describe('The settled note, by its id') })
    .strict()
    .optional()
    .describe('Open a settled note again'),
  suggest: z
    .object({
      move: z.string().describe('The move, by its label or the state it reaches, such as triage'),
      values: z.record(z.string(), z.string()).optional().describe('A value for each need of the move, by the need\'s name: owner (an email), scope, label:<name>, link:<rel>; a number as its digits'),
      why: z.record(z.string(), z.string()).optional().describe('One line of why for each value, by the same names'),
      duplicate: z.string().optional().describe('An item in the same space this one looks like a repeat of'),
      unsure: z.string().optional().describe('For a need you could not fill: what you would need to know'),
      set: z
        .object({
          need: z.string().optional().describe('On the first request: the need they share, in one or two sentences'),
          work: z.string().optional().describe('The item that serves them all, by key'),
          new: z.object({ title: z.string(), kind: z.string().describe('Its type, such as shop/shop-work') }).strict().optional().describe('Or the item they would become, filed when the set is sent'),
          with: z.string().optional().describe("On each other request: the first one's key, whose need and work it takes"),
        })
        .strict()
        .optional()
        .describe('Requests that share one need: their picks reach the owner as one card, sent in one press, and each asker still gets their own answer'),
    })
    .strict()
    .optional()
    .describe("Propose the values a move needs, each with why, for a person to accept in one press (guide#the-triage-job). It changes nothing on the item, so any policy allows it; it stands until the item moves. On a decision record that waits, move is accept or declined and values.note the analysis and the pick: its rulers see it filled in, until the record is ruled or revised (guide#suggesting-a-ruling)"),
  align: z
    .object({
      verdict: z.enum(['fits', 'against']).describe('fits: nothing its program wrote down stands against it. against: it goes against a line, or is not the program\'s to solve'),
      brief: z.string().describe('What the weighing found, for a person to read in two minutes, at most 1600 characters, in the shape guide#alignment gives'),
      line: z
        .object({ record: z.string().describe('The accepted record that decided the line (SHOP-2001)'), quote: z.string().describe('The line\'s own words, from the record or from the seam of its spine that cites it') })
        .strict()
        .optional()
        .describe('With against: the written line it goes against. The hub checks the quote is there'),
    })
    .strict()
    .optional()
    .describe("Write how the item weighs against what its program wrote down (guide#alignment): of the problem when an ask arrives, of the fix when its plan is shaped. It changes nothing on the item and stands until the item's title or body changes. An ask from outside the space's team is accepted, and its plan approved, only with one that fits (VAN-3148)"),
  key: z.string().max(200).optional().describe('Set by the door; leave it out'),
};

export const ITEM = {
  name: 'vantage_item',
  description:
    'Act on tracked items: claim one, change every item a query finds (command), undo what a run changed (undo), name this conversation the one work started for a program wakes (stand), move it, put it in an area of its space or take it out (area), ask a person a question on it or withdraw one your side asked, hand a person a step only they can do, as a card on the item (task), finish a run on it, hold or release it, watch it, snooze it out of your Inbox, place it in order, put it in a plan or take it out, delegate it to agents, start it, accept a proposal, measure a goal, keep a round of its checkpoint, say a stale item still holds, tick a criterion of its Done when, give a done item its showcase or mark one for it, make a criterion a part or a part a criterion, split or merge items, start a new plan like one (stamp) or mark one a starter, discard an item made by mistake or restore it, note, edit or retract a note, suggest the values a move needs, weigh it against the lines its program wrote down (align), attach or remove a file (detach), or link, several actions in one call, each landing alone with one line. Read an item with vantage_read VAN-12 (its moves open to you are in its card); change its title, labels, tags, owner, scope, or body with vantage_patch.',
  shape: {
    actions: z
      .array(z.object({ ...action, attach: z.object({ name: z.string(), data: z.string().describe('The file in base64, or upload:<id>'), contentType: z.string().optional(), caption: z.string().max(CAPTION_MAX, tooLongError('caption', `a file's caption is at most ${CAPTION_MAX} characters; say more in a note that embeds the file`)).optional().describe('What it shows, in a few words. A body or a note embeds the file by its name: ![words](board.png)'), shot: z.object({ screen: z.string().min(1).max(120).describe('The screen the picture is of'), when: z.enum(['before', 'after']).describe('Taken before or after the change'), data: z.string().max(200).optional().describe('The test or demo data it was taken on') }).strict().optional().describe('For a picture: what it shows. A showcase uses pictures that say this') }).optional() }).strict())
      .min(1)
      .max(20),
  },
  /**
   * On a laptop a file is given by its path, and the bridge sends its
   * bytes. The bridge checks only what it reads or rewrites; the hub
   * checks the rest by its own schema, which the bridge lists in place of
   * this one (`hub-contract.ts`).
   */
  laptopShape: {
    actions: z
      .array(
        z.looseObject({
          item: z.string().optional(),
          claim: z.unknown().optional(),
          handout: z.unknown().optional(),
          finish: z.looseObject({ seconds: z.number().optional(), cost: z.unknown().optional() }).optional(),
          key: z.string().optional(),
          attach: z.object({ file: z.string().describe('Absolute path of the file on this machine'), contentType: z.string().optional(), caption: z.string().max(CAPTION_MAX, tooLongError('caption', `a file's caption is at most ${CAPTION_MAX} characters; say more in a note that embeds the file`)).optional().describe('What it shows, in a few words. A body or a note embeds the file by its name: ![words](board.png)'), shot: z.object({ screen: z.string().min(1).max(120).describe('The screen the picture is of'), when: z.enum(['before', 'after']).describe('Taken before or after the change'), data: z.string().max(200).optional().describe('The test or demo data it was taken on') }).strict().optional().describe('For a picture: what it shows. A showcase uses pictures that say this') }).optional(),
        }),
      )
      .min(1)
      .max(20),
  },
  /** Where the laptop's schema takes the place of the hub's in what the bridge lists: a file by its path. */
  laptopParts: [['properties', 'actions', 'items', 'properties', 'attach']],
};

const READERS = ['markdown', 'youtrack', 'github', 'jira'] as const;

export const WORK_IMPORT = {
  name: 'vantage_work_import',
  description:
    'Bring work in once, item by item: tickets from another tracker (reader youtrack, github, or jira), or a Markdown roadmap (reader markdown). A ticket becomes an item with its state, owner, labels, body, comments as notes, files, and a link back; its key is the ref, so a second run makes nothing twice. A mapping file (YAML) says what each field becomes: epics to a roadmap kind, their subtasks to parts. A tracker import is a dry run unless dryRun is false: it counts by kind, state, and owner and lists every value not mapped.',
  shape: {
    reader: z.enum(READERS),
    kind: z.string().describe('The kind a ticket goes to when the mapping picks no other, by its address (shop/work/bugs)'),
    text: z.string().max(500_000).optional().describe('For markdown: the roadmap'),
    mapping: z.string().max(200_000).optional().describe('The mapping file\'s YAML'),
    dryRun: z.boolean().optional(),
  },
  /** On a laptop the bridge reads the tracker itself, with a token from a file, and sends the tickets in batches. */
  laptopShape: {
    reader: z.enum(READERS),
    kind: z.string().describe('The kind a ticket goes to when the mapping picks no other, by its address (shop/work/bugs)'),
    source: z
      .object({ url: z.string().optional(), project: z.string().optional(), repo: z.string().optional(), email: z.string().optional() })
      .strict()
      .optional()
      .describe('The tracker: youtrack { url, project }, github { repo: owner/name, url for a GitHub Enterprise server }, jira { url, project, email }'),
    tokenFile: z.string().optional().describe('Absolute path of a file that holds the tracker\'s token; it is read here and never passes through you'),
    mapping: z.string().optional().describe('Absolute path of the mapping file; a dry run writes a starter there when it is missing'),
    file: z.string().optional().describe('For markdown: absolute path of the roadmap'),
    dryRun: z.boolean().optional(),
  },
};

export const QUEUE = {
  name: 'vantage_queue',
  description: 'What you may pick up: items their owner delegated to agents acting for your person or to you, and items a role you hold waits on; not done, not waiting for a person, and not claimed by another run, in their owner\'s order (a running plan\'s work first, then a draft plan\'s, then priority, then place; never the backlog), each with what to read first (addresses and sizes) and the last handoff note. Then claim one with vantage_item.',
  shape: { kinds: z.array(z.string()).optional().describe('Kinds to look in, each by its address (shop/work/bugs); every kind you may work when left out'), limit: z.number().int().min(1).max(20).optional() },
};

export const LEASE = {
  name: 'vantage_lease',
  description:
    'Lease any thing while you work on it: a record, a page, a document, a view (workspace/document#views.<id>), or an item (its lease is its claim). Reads, lists, and the viewer show who holds it and since when; it never blocks a write, any call you make on the thing renews it, and it lapses when your run stops calling. release lets it go. note, with ask for a question, leaves a word on the thing for whoever leases it and its owner, wherever they run. Lease before a long edit.',
  shape: {
    address: z.string().min(1).describe('The thing: SHOP-2001, workspace/document, workspace/document/pages/x.md, workspace/document#views.context, or VAN-12'),
    release: z.boolean().optional().describe('true lets your lease go'),
    note: z.string().max(4000, tooLongError('note', 'a note is at most 4000 characters')).optional().describe('A word for whoever leases it and its owner'),
    ask: z.boolean().optional().describe('With note: it is a question'),
  },
};
