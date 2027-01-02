# The host contract

Vantage owns every agent conversation: its words, its person, its template,
and the host it runs on (ORC-0077). A host is whatever runs the agent: a
sandbox, a person's own machine, or an agent app behind an adapter. The hub
talks to every host the same way, with the eight verbs of this contract:
start, send, steer, answer, interrupt, stream, resume, stop.

This page is the contract in words. `packages/host/src/contract.ts` is the
same contract as types and parsers, and `packages/host/src/suite.ts` is the
suite every host passes. This is contract 1.

## The shape

A host is a program that reads frames on its input and writes frames on its
output. A frame is one JSON object on one line. Anything that can carry
lines both ways can carry the contract: a process's input and output, a
socket, or a pair of web requests. The hub's side sends commands. The host
answers each command with one reply, and sends what its conversations do as
numbered events.

A host runs for one person, or for every person where it is shared, and holds many conversations at once. Every
command and every event names its conversation by the id the hub keeps it
under.

The loop is the host's. The hub does not hold the agent's process, its
tools, or its permissions. It keeps the conversation's words and the line
of messages that wait, and it sends one message at a time.

## Hello

The host's first frame says what it speaks:

```json
{"hello": 1, "agent": "claude-code", "person": "ada@example.com"}
```

`hello` is the contract's number. It moves only on a break no host could
pass over, and the hub never refuses a host for it. `agent` is the agent the
host runs. `person` is the sign-in address the host runs for. A host that
has no way to do a verb says so with `cannot`, which may hold `interrupt`,
`steer`, `answer`, and `stream`: `{"hello": 1, "agent": "an-app", "person": "ada@example.com", "cannot": ["interrupt"]}`.
Every host does the other four verbs.

A host names what it can do beyond those verbs with `can`, by name:

| Name | What the host can do |
|---|---|
| `files` | A send names files its person attached, by their path at the hub. |
| `limits` | A send says what its turn may spend. |
| `rewind` | A conversation goes on from an earlier point of its session, or a turn cut short goes on. |
| `fork` | A conversation goes on from another's session, as a side conversation. |
| `grow` | A send's limits may name a bigger budget (`more`), which a turn that nears them moves to by itself. |
| `secrets` | The agent asks its person for a secret on a card. |
| `model`, `effort`, `persona` | The picks a conversation takes before its first message. A start or a resume on a person's machine names the model and the effort. |
| `switch` | A send says what its turn runs on (`runs`), so a conversation goes on with another model or effort partway through, in the session it has. |
| `stack` | A start or a resume may carry every instruction the conversation reads (`stack`), and the host keeps its person's own instruction files out of it. |
| `worktree` | A start or a resume names the repository the conversation builds in (`repository`), and the host runs it in a worktree of that repository made for it alone. |
| `names` | A start or a resume says which emoji leads the conversation's name (`mark`), a `rename` changes either, and the host tells a name its person gave it there (see What a conversation is called). |
| `hold` | A conversation stays in its person's list until the hub settles it, and a turn's end says whether work it left goes on (see An item's builder). |

`{"hello": 1, "agent": "claude-code", "person": "", "can": ["model", "effort", "persona"]}`.
A host that names nothing does the verbs alone, and still runs a
conversation. The hub asks a host only for what it named, and what the
hub itself carries: a command never carries a field for an ability its
host did not name. A person who asks a conversation for something its
place did not name is told so in plain words. The message box shows the
picks the place named. A machine whose host names no `model` keeps its
agent's own model, and one that names no `persona` its own persona. Where
it names no `switch`, a conversation keeps the model and the effort it
began with.

Each side passes over what it does not know, so a hub and a host of
different releases still run a conversation together. A host takes a
command with a field it does not know and does what it knows of it. The
hub passes over a name in `can` or `cannot` that it does not know, and
keeps it, so a newer hub knows it with no new hello. It passes over an
event of a kind it does not know, whose place it keeps, so the next event
is no gap. An event of a kind it knows that does not fit keeps its place
too: the hub shows nothing of it and hears what follows. A session that ended has ended
whatever else its event says. The suite holds a host to events that fit.
A frame's text may hold any character a tool wrote. The hub's database
keeps no U+0000 and no half of a surrogate pair, so the hub keeps U+FFFD in
the place of each and takes the frame: one frame never stops a machine's
line. A machine is here once the hub has kept what it sent. Where the hub
could not keep a batch, the host sends it again, and until it is kept the
machine reads as away, and its conversations say they wait on it.

A shared host runs every person's conversations on agent templates: Graft, which opens a
sandbox of its own for each one. Its hello names no person, `"person": ""`,
and it runs each conversation for the person its start or resume names. Only
the hub's own runtime may hold a shared host's line.

A shared host takes each conversation's commands in the order they come,
so the hub sends a conversation's first message right behind its start or
resume, and never waits a round trip for the open. The send waits for the
open. When the open fails, the host refuses the send as `no-conversation`,
after its refusal of the open.

## Commands

Each command has `do`, an `id` of its own, and the `conversation`.

| `do` | More fields | What the host does |
|---|---|---|
| `start` | `person`, `name`, `mark`, `template`, `model`, `effort`, `repository`, `stack` | Opens the conversation in a new session. One that is open already answers as it stands, with the session it has. |
| `resume` | `person`, `name`, `mark`, `session`, `template`, `model`, `effort`, `from`, `repository`, `stack` | Opens the conversation in a session the host kept. The agent goes on knowing what was said. `from`, to a host that named `rewind`, goes on from an earlier point instead (see Going back). |
| `send` | `turn`, `message`, `words`, `files`, `limits`, `runs`, `hold` | Hands the agent one message, with the files it carries, to a host that named `files`, what its turn may take, to one that named `limits`, what its turn runs on, to one that named `switch`, and `hold: true` for an item's builder, to one that named `hold`. It begins the turn the hub named. A send that names a turn the host took already, since the conversation was opened, is answered as taken and begins nothing. |
| `steer` | `turn`, `message`, `words` | Hands the agent one more message of its person's during the turn named, which it reads as an instruction between its steps, as on the person's own machine (ORC-0077 point 12). The turn goes on with it. A steer the host took already is answered as taken. |
| `answer` | `call`, `answer` | The person's answer to the question the agent asked in `call` (an `asked` event). The turn goes on with it. |
| `interrupt` | | Stops the turn under way. The session stays open. |
| `stream` | `after` | Sends again every event after place `after`, then goes on live. |
| `settle` | | To a host that named `hold`: the hub is through with a conversation it held, until it sends to it again. The conversation need not be open. |
| `rename` | `name`, `mark` | To a host that named `names`: the conversation is called `name` now, led by `mark`. The conversation need not be open. |
| `stop` | | Ends the session's process and closes the conversation. What the host keeps of the session stays, for a resume. |

`template`, on a shared host alone, is the agent template the conversation
runs on (ORC-0077 point 10): the hub held it to one its person may use.
The host runs that template's model, instructions, and tools, and refuses
a template it does not know as `failed`. A person's own machine runs its
own agent and gets no `template`.

`model` and `effort`, to a person's machine whose host named each, are what
the hub decided the conversation runs on (ORC-0080 point 6): the model an
admin locked, else the one picked in it, else its person's default, else
the hub's. So work the hub sends to a machine costs and answers as the hub
expects, whatever the machine's own default is. `model` is an id, or a
family's name for its newest model, as `opus` is; `default` is the
machine's own. A host that cannot run the model refuses the start and says
why, and never runs another in its place. A session the person moved to
another model on the machine may keep it through a resume. The shared host
reads both back from the hub instead.

`runs`, on a send to a host that named `switch`, is the whole of what the
turn runs on, decided the same way as the message goes: `{"model": "opus",
"effort": "high"}`. `model` always goes; an empty one is the host's own. No
`effort` is the model's own level. The host moves the session it has open
before the turn begins, so the agent goes on knowing what was said, and work
it left in the background goes on. The turn's `turn.started` names the model
that runs. A turn that cannot run on it fails and says why, and never runs
on another in its place. A send with no `runs` leaves the session as it is.

`repository`, to a host that named `worktree`, is the repository the
conversation builds in, as `host/owner/name`. The hub names it for a run
of an item, so each builder it starts has a folder of its own. The host
runs the conversation in a worktree of that repository made for it
alone, cut from the default branch as the forge holds it, and keeps the
worktree while it keeps the session, so a resume goes on in the same
folder. A host that holds no copy of the repository runs the conversation
where it runs any other, and the start is no failure. The shared host
names no `worktree`: its sandbox is already a copy of its own.

`stack`, to a person's machine that named `stack`, is every instruction
the conversation reads, as one text the hub worked out: an item's
builder's, which hold none of its person's words, or their chief of
staff's. The host puts it after its agent's own words, whole, and keeps
its person's own instruction files out of the session, so nothing is read
twice and a builder reads nobody's. It sets `VANTAGE_STACK_HANDED` in
the session, so the hooks there write and say nothing. A resume carries it as it
reads then. A start with none runs a session as the person's own there
do, on the memory file the plugin keeps. The shared host reads its own
back from the hub (`stack`).

`person` is the sign-in address the conversation runs for. `name` is what
the conversation is called where its person sees it on the host: a session's
title, or a thread's. `turn` and `message` are the hub's own ids for the turn
and the message that begins it.

## Replies

A host answers each command once, naming the command's id in `re`. The
hub sends a command again when its line to the host dropped before the
reply came, so every command is safe to take twice: a start or a resume of
a conversation that is open answers as it stands, and a send of a turn the
host took begins nothing.

```json
{"re": "cmd_1", "ok": true, "session": "0b8f6f0e-5c0e-4a53-9d3b-2f1f2f6f9a10", "at": 0}
{"re": "cmd_2", "ok": false, "why": "busy", "says": "A turn of this conversation runs already."}
```

- `session` is on the reply to a start and a resume: the session that is
  open now, which a later resume names.
- `at` is the place of the conversation's newest event when the host
  answered, 0 before any. It is on the reply to a start, a resume, and a
  stream.
- `gap` is `true` on the reply to a stream that could not send every event
  asked for, because the host let the oldest go.

A refusal says `why` in one word and `says` it in a sentence a person can
read.

| `why` | When |
|---|---|
| `not-yours` | A start or a resume names a person the host does not run for. A host runs only its own person's conversations. |
| `no-conversation` | The conversation is not open on this host. The hub opens it with a start or a resume. |
| `no-session` | A resume names a session the host does not hold. The hub starts a new one, and tells it what was said before (see A session new to its conversation). |
| `busy` | A send while a turn runs, or while one was sent and has not begun. The hub keeps the line of waiting messages and sends the next when a turn ends. |
| `no-turn` | A steer names a turn that is not running: it ended first. The hub sends the message as the next turn. An answer names a call no question waits on. |
| `cannot` | The host has no way to do this verb, and said so in its hello. |
| `failed` | A start or a resume could not open the conversation, because what runs it did not start: a shared host's sandbox, say. `says` says why. |
| `bad-frame` | The line is not a command of this contract. The reply names the frame's `id` when it had one, and `""` when it had none. |

## Events

An event frame names its conversation, its place, and what happened:

```json
{"conversation": "cnv_1", "n": 3, "event": {"kind": "text", "turn": "trn_1", "block": 0, "delta": "Hello"}}
```

`n` counts from 1, by one, each time the conversation is opened by a start
or a resume. The hub keeps the newest place it took. After its line to the
host drops, it sends `stream` with that place and takes what it missed.

| `kind` | Fields | Meaning |
|---|---|---|
| `turn.started` | `turn`, `message`, `model` | A turn began. `model` is the model that answers, or empty before the host knows. |
| `text` | `turn`, `block`, `delta` | More of the answer's text. `block` counts the answer's parts from 0. |
| `thinking` | `turn`, `block`, `delta` | More of the answer's thinking. |
| `tool.started` | `turn`, `call`, `name`, `input`, `parent` | A tool call. `parent`, when present, is the call of the subagent it runs under. |
| `tool.ended` | `call`, `input`, `output`, `error`, `pictures` | The call ended. `input`, when present, is the call's whole input, from a host that told its start before the agent had written all of it. `output` is text, cut where it is very long. `pictures` are those the tool handed the agent, each a file at the hub (see No bytes on the line). |
| `pushed` | `repository`, `branch`, `commits` | The agent's shell pushed commits to a forge. `repository` is `host/owner/name`, and `commits` are those new there, oldest first, at most 20, each with its whole `sha`, its `message`, and its `files` (see A push from a sandbox). |
| `todos` | `turn`, `todos` | The agent's list of what it is doing. |
| `asked` | `turn`, `call`, `ask` | The agent waits on its person, in the tool call `call`: `ask` is `{"kind": "question", "questions": [...]}`, each with `question`, `header`, `options` (each a `label` and a `description`), and `multiSelect`; or `{"kind": "plan", "plan": "..."}`; or, from a host that named `secrets`, `{"kind": "secret", "name": "...", "label": "...", "reason": "..."}` (see A secret for the agent). |
| `turn.grew` | `turn`, `why`, `usd`, `steps`, `costUsd` | The turn neared the limit `why` (`cost` or `steps`) and goes on, on the bigger budget its send named (see Limits on a turn). `costUsd`, when present, is what it had spent by then. |
| `turn.ended` | `turn`, `outcome`, `model`, `tokens`, `costUsd`, `ms`, `error`, `point`, `limit`, `resumable`, `running`, `context` | The turn ended: `done`, `stopped` by an interrupt or a stop, or `failed` with `error`. `point` is where the session stood after it, `limit` (`cost` or `steps`) the limit that stopped it, `resumable` a turn the host cut short, which its person may go on with, and `running`, from a host that named `hold`, that a command or a subagent the agent left going still runs. `context` is what the session holds now, in `tokens`, and how long the model keeps it cached, in `cacheMs`, where the agent said both: the hub sums a quiet session up before that time ends. |
| `suggestion` | `turn`, `text` | What the person might say next, after the turn ended. |
| `task.started` | `task`, `description`, `call`, `background`, `link` | The agent set work going in a subagent or in the background. `link`, when present, opens the subagent's own conversation, where the host keeps it one, such as `t3code://threads/<environment>/<thread>`; the hub's page follows only `t3code:` and `https:`. |
| `task.ended` | `task`, `status`, `summary` | That work ended: `completed`, `failed`, or `stopped`. Work with no end when its conversation closes is ended by the hub, as cut off. |
| `compacted` | `trigger`, `before`, `after` | The session's context was summed up, `auto` at its ceiling or `manual` when asked, with its size in tokens before and after. |
| `limits` | `status`, `window`, `used`, `resetsAt` | The usage limits of the credential the host spends changed: `allowed`, `allowed_warning`, or `rejected`. |
| `steered` | `message`, `taken` | A steer's message: the agent read it in the turn (`taken` true), or the turn ended before it did (`false`), and the hub sends it as the next turn. Each steer the host took is told once, before its turn ends. |
| `session.ended` | `why`, `error` | The session's process is gone: `stopped` by a stop, `idle` after it rested too long, or `exited` when it fell over. The conversation is closed on the host. The next message needs a resume. |

Every turn that starts ends, with one `turn.ended`. A turn under way when
its session ends is ended first.

An agent may begin a turn itself, with no message from its person: work it
left running ended and woke it. The host tells that turn like any other,
with a turn id of its own making that starts `own_` and an empty `message`.
A send while it runs is refused as `busy`, and a steer goes into it.

## Steering a turn

A person's message while a turn runs goes into that turn, where the host
can steer: the hub sends `steer` with the running turn, shows the message
in the conversation at once, and the agent reads it between its steps.
Only the person the conversation runs for sends to it. Where the host said
it `cannot` steer, or refuses a steer as a verb it does not know, the hub
keeps the message and sends it as the next turn, as before. A message the
hub scheduled, and one that begins the conversation again, always waits
for the next turn.

## A question for the person

An agent may stop to ask its person something: its question tool, or a
plan it wants taken. The host tells it as `asked`, and the turn waits. The
hub shows it as the same card a question of Sprout's own shows as, and
sends the person's answer as `answer`: `answers` maps each question's text
to its answer, `allow` takes or turns down a plan, and `note` is the
person's own words beside it. The turn goes on with the answer. A turn
that is stopped, or ends, while it waits lets the question go. A host
that cannot put a question to its person says it `cannot` answer, and its
agent asks in words: the hub heads each message it sends such a host
with a line that tells the agent so, since its person reads the
conversation in Vantage and a question left in the host's own window
waits where they never look. When its agent calls its question tool anyway, and
the host passes the call on as `tool.started` (Claude Code's
`AskUserQuestion` or `ExitPlanMode`), the hub draws the same card from the
call, and carries the person's answer the one way such a host takes it: it
interrupts the turn and sends the answer as the person's next message.
When the person answers in the host's own window instead, the call's
`tool.ended` closes the card with the answer read from the tool's output,
and a later answer in Vantage is refused.

## A secret for the agent

A host that named `secrets` relays its agent's ask for a secret (a token,
a key, a password) as `asked`, of kind `secret`, with the `name` it is
stored under, a short `label`, and the `reason`. The hub shows it as a
private card, and the value the person types goes from the card to the
hub's sealed store (VAN-2044). The host never sees it: the hub's `answer`
says only `saved`, true when it was stored. An agent on the shared host
asks through Sprout's own `request_secret` tool, which the hub serves to a
Platform admin's conversation alone.

## Going back

Each turn's end names its `point`, where the session stood after it. The
hub keeps each point and never reads one: it is the host's. When the
person goes back to before a message, the hub ends the open session and
resumes with `from: {"at": "<point>"}`, the point after the turn before
that message, or `"at": null` for the first message, which opens a new
session that knows nothing said. A side conversation goes on from another
conversation's session: its resume names that session, with
`from: {"at": "<point>", "fork": "<the other conversation>"}`, and the host
goes on from the point in a session of the side conversation's own,
leaving the other as it was. A host takes these only once it named
`rewind`, and a side conversation once it named `fork`.

## A session new to its conversation

The hub's record is what a session is rebuilt from (ORC-0063); what a
host keeps is a speed-up. When a host answers a `start` for a
conversation that already has words, because the host let its session
go, its sandbox was lost, or the conversation began in the hub, the
hub's first `send` to it carries what was said before ahead of the
person's message: what the person sent, what the agent answered, and the
tools it used, headed as coming from the hub, as the person still sees
it. What they went back past, and what came before they began a new
session on purpose, stays out. Where it runs long the newest of it goes,
and it says how much is left out. A host needs nothing new for it: it
reads as the message's words.

## Limits on a turn

A send to a host that named `limits` says what its turn may take:
`{"usd": 5, "steps": 40}`, its model spend in US dollars and its
steps. A step is one answer of the model, with the tools it calls. The
host lets a turn at either limit say what it did and what is left, and
stops one that goes on past that. Its `turn.ended` says
`outcome: "stopped"`, the `limit` it reached, and `resumable`.

To a host that named `grow`, the limits may carry `more`, a bigger budget
in the same form: `{"usd": 5, "steps": 40, "more": {"usd": 20, "steps":
400}}`. When the turn nears a limit and still gets somewhere, the host
moves it to `more` once, by itself, says `turn.grew`, and the turn goes on
with no stop. A turn that goes in circles (it makes the same few calls
over again, or every call fails) ends at its first limits. The hub sends
only a `more` its person has the money left for, so a host never asks.

## An item's builder

A builder is a conversation the hub started on an item. Its turn is its
hold on the item, so the hub must know three things a host alone sees,
and tells it one thing a host cannot know. They go only to a host that
named `hold`.

- A turn that ends while a command or a subagent it left going still
  runs says `running: true`. The builder is at work: the hub leaves the
  item with it. The agent's own turn follows when that work ends, or the
  session ends.
- A turn that ends without it is the end of the builder's part for now.
  The hub lets go of the item, and starts the builder again in the same
  conversation, unless the item is done, waits on something, or asks its
  person.
- A session that ends, however it ends, says so with `session.ended`, and
  `error` when work it left going was cut off with it.
- A host ends a turn before it ends its session. Where it did not, or took
  a message and began no turn for it, the hub ends that turn itself when
  it hears `session.ended`: failed, with the event's `error`, or stopped
  where the session was stopped. A conversation never shows as working for
  a session that is gone.
- The host does not close a session as idle while such work runs, up to a
  limit of its own. A host whose conversations live in an app that goes on
  without it, such as T3 Code, needs no limit.
- A host that starts again while a builder works cuts it off. That is the
  machine's doing, never the item's: the hub lets go of the item, starts
  the builder again, and does not count that start among the item's
  tries. Only an item's own stops send it to its person.

A send with `hold: true` keeps the conversation in its person's list on
the host, where the host has such a list, even while it rests: the hub
may wake it at any moment. `settle` ends that: the item closed, waits, or
asks, and the host may put the conversation away as it does any other
that rests. The next send with `hold` brings it back.

## What a conversation is called

A host with a list of its own shows each conversation in it, beside those
its person started there. `name` is the conversation's title on the hub,
word for word, and `mark` the emoji of its kind: 💼 the chief of staff, 🐝
an item's builder, 💭 a step that shapes an item, 🌱 any other chat. The
hub's own list shows the same two, so a chat reads alike in both.

The title is one, and either side may change it. A person who renames the
conversation on the hub has a `rename` sent to its host. One who renames it
on the host has the host tell the hub, in a frame of its own that is no
event, since the conversation need not be open:
`{"named": {"conversation": "conv-1", "name": "The till"}}`. `name` carries
no mark. The hub takes it as the title and answers with a `rename`, which
puts the mark back. A host tells only a name its person typed, never one
the hub gave, and only of a conversation the hub gave a mark. A host that
did not name `names` is sent the name alone.

## A push from a sandbox

A session on a person's own machine reports its commits to the hub
through the plugin's hooks. A sandbox runs none, so a host that gives a
conversation a sandbox says `pushed` for each push that landed, once, in
the turn that made it. It names the repository by the forge's own
address, whatever address the sandbox reaches it at, and only commits the
push made new there: what the agent fetched from others is not its work.

The hub keeps the commits as the conversation's own in the transaction
that takes the event, so a hub that restarts loses none, and reads the
repository at once. A commit that names an item claims it for the
conversation when nobody holds it, and is linked as its proof. A host on
a person's own machine sends no `pushed`. A hub too old to know the event
passes it by.

## What a host keeps

A host keeps each conversation's session past its own process, so a resume
works after the host starts again. A process that starts holds no
conversation open: its hello tells the hub that every conversation it had
open there is closed, and a turn that was under way is lost. A host whose
conversations outlive its process names those it still holds in its
hello's `holds`: `{"hello": 1, "agent": "claude-code", "person": "", "holds": ["conv-1"]}`.
Each keeps its turn, the work left running in it, and its commands, which
the hub sends again; Graft does this through a release (GRF-1005), and its
runner for each T3 Code thread it follows: the thread and its agents work
on while no runner is there, and the next one tells what they did. The hub
asks each it holds for what followed the last event it took (`stream`),
and sends a `stop` for one it let go of meanwhile.

Work left running in a conversation that is closed, however it closed, was
cut off with its session. The hub ends each piece itself, as stopped, tells
the agent with the next words it is handed, and wakes a chat once to tell
it; a builder is started again by its item. It keeps enough of a conversation's
newest events to answer a stream after a dropped line. It keeps nothing
else of the conversation: the words are the hub's.

## A host the hub cannot call

A person's own machine takes no calls from outside, so the machine calls
the hub and the frames ride two web requests, as the signed-in person:

- `GET /api/v1/hosts/<machine>/frames` is the hub's commands, as an event
  stream that stays open. Each event's data is one command frame. A
  command stays in the hub until the host answers it, and the stream
  sends every unanswered command again each time it opens.
- `POST /api/v1/hosts/<machine>/frames` with `{"lines": [...]}` is what
  the host said, one frame to a line, in the order it wrote them. No
  lines is a beat: the machine is awake.

The carrier (`packages/host/src/carrier.ts`) is the machine's end: it
starts the host, sends its hello up before it lets a command through, and
opens a dropped line again. `vantage host run` runs it. The listener the
plugin sets up (`scripts/listen.sh`) carries the same line with shell and
curl alone, in either edition, through pipes with no name on disk, so no
search of its folder can take a command, while its person names the machine as a
host: under Your machines on the hub's Tokens and connections, or with
`vantage host on`. It runs `graft-runner --person <address>`, or the
command its person set in `VANTAGE_HOST_COMMAND`, with `{person}` for
their address. The hub refuses a line for a machine its
person has not named, where its admins turned hosts off, and a hello that
names another person.

`GET /api/v1/hosts` names the runner the hub needs there, as
`runner: {version, sha256}`: the oldest version it runs conversations on,
and what each platform's program of that version hashes to
(`packages/host/src/runner.json`). Whoever holds the line compares it with
`graft-runner version` before it starts the runner, and each time a
dropped line opens again, since the hub may be a newer one. An older
runner is replaced by the one its release publishes, whole and checked
against that sum, before the line is held; a runner with no turn under
way ends itself when its program is replaced, and starts again as the new
one. It only ever goes up, a build that names no version is left alone,
and so is a command the person set. A runner that could not be updated
takes no conversation: the machine says why with `{"lines": [], "behind":
"<why>"}` on the same `POST`, each conversation that waits on it shows
that, and it tries again every five minutes.

The shared host holds the same line for every person's conversations, as
the hub's own runtime: `GET` and `POST /api/v1/shared-host/frames`. A
conversation on it names its host `sandbox`. Where an admin turns the shared
host on (`hosts.shared` in Sprout's settings), a conversation that names an
agent template its person may use runs there (ORC-0077 point 13), and one
that names none runs on the admin's default template (`hosts.template`,
ORC-0080). The hub runs no conversation of its own: a person with no place
for one is told Sprout is off for them. Graft reads each one back before it opens a sandbox
for it (`GET /api/v1/sprout/shared/<conversation>`): its person, whether it
still runs there, which copy of its template runs (`template`: its
`version` and `mark`, or `why` none does), what its person may still
spend, and what an admin holds Sprout back from in an app (`apps`: each
app's name to `none`, `read`, or `change`; an app that is not named is not
held). Graft gives the session none of a `none` app's tools, only the ones
that read of a `read` one, and none that reach another person of a
`change` one. Each turn there counts against its person's model
allowance, as a chat on their own machine does.

A job the hub fires runs there too, as a conversation (ORC-0077 point 1),
while the runtime holds the shared host's line and the job's template is
one its catalog entry marks `hosted`: the runtime serves every tool it
needs there. Its conversation is its
person's, or for a space job its installer's, on the job's template, and
its first message is the fire's brief. Its read-back names the job
(`job`: the install, the run, its workspace, mode, and how it acts), and
what it may spend is what the install may still spend. Graft lends its
tools that job's authority and writes each turn as the run's entry in
the catalog, where the hub meters the install. So a job's turns never
count against its person's allowance, and its person's list of
conversations leaves it out.

A sandbox is throwaway (ORC-0077 point 9). At the end of each turn, and
when a conversation there goes quiet, Graft packs its work folder, with
the agent's own session in it, and
keeps it in the hub (`PUT /api/v1/sprout/shared/<conversation>/files`, one
zstd tar of at most 2 GiB, in place of the last). The next message's
sandbox unpacks it (`GET` on the same path, 404 when none was kept) before
the session resumes. The pack goes when the conversation goes. Only the
runtime's own agent or an admin keeps or reads it.

## The conversation is the line's unit

Order matters only inside one conversation (ORC-0077). The hub takes a
batch by conversation: each conversation's frames in the order they came,
beside every other conversation's, and the events of one that came
together are one write, however the host mixed them with others'. A reply
goes with the conversation its command was for, in order with its events,
so a host sends a reply before the events that follow from it. A host may
send several batches at once, so long as each conversation is on one
batch at a time.

The hub answers each batch with what it takes beyond the contract's own
frames: `{"ok": true, "takes": ["merged", "room"]}`. To a hub that takes `merged`,
one frame may carry the pieces of one answer's text that follow each
other, from the same turn and block, with `from` the place of the first
and `n` the last's:

```json
{"conversation": "cnv_1", "n": 7, "from": 5, "event": {"kind": "text", "turn": "trn_1", "block": 0, "delta": "Hello there"}}
```

A host merges only while a conversation's frames wait for the line, so a
busy hub takes fewer, larger frames and an idle one each piece as it
comes. It merges nothing for a hub that names nothing: an older hub reads
a merged frame as a gap. A merged frame that begins among the places the
hub took already asks the host again, with `stream`, from the newest place
it took. The shared host sends a person's conversations ahead of a job's.

## The room the conversations run in

To a hub that takes `room`, the shared host says about once a minute
what it runs on, in one frame of its own:

```json
{"room": {
  "at": "2026-01-05T15:00:00Z",
  "nodes": [{"name": "node-1", "ready": true, "cpu": 3.86, "memory": 27786387456, "usedCpu": 1.3, "usedMemory": 6120328397, "otherCpu": 0.81, "otherMemory": 2069889024}],
  "boxes": [{"id": "sbx-1", "node": "node-1", "kind": "conversation", "conversation": "cnv_1", "shape": "3f9c", "since": "2026-01-05T14:13:00Z", "keepCpu": 1.5, "keepMemory": 4328521728, "usedCpu": 0.9, "usedMemory": 2254857830, "agentMemory": 1932735283, "agentLimit": 7516192768, "cpuLimit": 2}],
  "shapes": [{"mark": "3f9c", "agents": ["code-helper"], "cpu": 1.5, "memory": 4328521728, "held": 2, "want": 1}],
  "spares": {"floor": 1, "share": 25},
  "scale": {"min": 1, "max": 3, "target": 2, "state": "steady"}
}}
```

CPU is in cores and memory in bytes. A box is a `conversation`'s, a warm
`spare` nobody took yet, or `other`, the host's own work; one with no
`node` waits for one. It is named by its conversation, never by its
person: the hub knows whose it is. A node's `other` figures are what pods
that are no box of this host's keep there, with `shared` when they are more
than what every node runs. A shape is what a start makes: the agents that
make it (an empty name is a conversation on none), what one box keeps, the
boxes people hold, and the warm ones wanted beside them. `scale` is the
cluster's own adding and removing of nodes: `steady`, `adding`, `removing`,
or `refused`, with `since`; a room without it has a fixed number. `kills`
names the conversations whose agent was killed at its memory ceiling, and
when. What the host may not read it leaves out and lists in `unread`
(`nodes`, `others`, `use`, `scale`), so the page says so. The hub keeps
the last word, and the day in stretches of five minutes for a week, for
the admin page **Running now**.

While an admin has that page open, the hub says so down the line to a host
whose hello names `watched` in `can`, in a frame that is no command and
gets no answer:

```json
{"watched": {"room": 60}}
```

Someone looks at the room for that many seconds more. The hub says it again
while they do, so it wears off by itself. Until it does, the host tells its
room every few seconds and as soon as something in it moves.

The hub takes the frame from the shared host
alone and passes it over from a person's machine.

## No bytes on the line

A line carries every conversation of a hub, so one large frame holds all
of them back. A file crosses as a path at the hub, never as its bytes:
`{"name": "notes.txt", "type": "text/plain", "size": 5, "path": "/sprout/shared/cnv_1/attachments/<id>"}`.
The other side fetches it, or stores it there, under its own token. A file
on a frame that carries its bytes (`data`) is no frame of this contract.

On the shared host, a send's files are at
`GET /sprout/shared/{conversation}/attachments/{file}`, which the runtime
puts in the sandbox's work folder before the message goes in. A picture a
tool handed the agent is kept first with
`POST /sprout/shared/{conversation}/pictures` (the picture as the body, its
type as the content type), which answers the file as `tool.ended` names
it. Only the runtime's own agent or an admin takes or keeps either.

## Not in contract 1

A folder to work in, chosen for each conversation, is the hub's today for
conversations it runs itself, and no host does it yet.

## The suite

`vantage host check` holds a host to the contract:

```sh
vantage host check --person ada@example.com -- <the host's command>
```

It starts the command, speaks the contract on its input and output as the
hub would, and says which cases passed. `--wait 120` gives a host with a
real model time to answer. The suite starts the command a second time part
way, to show a session outlives the host's process.

The suite's asks are plain words a real model follows, so one suite holds a
host with its real agent and the same host with a scripted agent, which a
landing's check can run with no model. A host's scripted agent follows this
rule for each message it is sent:

- `Reply with exactly this one word and nothing else: <word>` is answered
  with the word.
- `Write the whole numbers from 1 to 2000 in order, one on each line, and nothing else.`
  is answered with those numbers, one to a line, each its own piece of text
  with a pause of a few milliseconds before the next.
- A steer into a turn is read before the turn's next piece: the turn goes
  on as that message's own ask, by these same rules, and the host tells
  it `steered` and taken.
- `Use your question tool to ask me which I pick, <a> or <b>, then reply with exactly the one I pick and nothing else.`
  raises `asked` with one question, `Which do you pick?`, whose options
  are the two words, in the call `ask_<turn>`. The answer that names the
  call is said back as that question's answer, or `NONE` with none.
- A message that ends `: echo <word>` calls the tool `Bash` with
  `{"command": "echo <word>"}`, which answers the word, and is then
  answered with the word.
- A message that holds `: sleep <seconds> && echo <word>` and then a new
  line calls `Bash` with that command, which answers at once that it runs,
  and is answered `STARTED`. Three seconds later, with no turn running, the
  agent begins a turn of its own and says the word.
- `What was the one word I first asked you to reply with in this conversation? Reply with exactly that word and nothing else.`
  is answered with the word of the session's first message of the first
  kind, or `NOTHING` with none.
- Anything else is answered `OK`.

`packages/host/src/test-agent.ts` holds the asks and the rule as code, and
`packages/host/src/reference.ts` is the smallest host that keeps the
contract, which the hub's own tests talk to in place of a machine.

A host's own repository runs the suite in its check from one file:
`bun build packages/host/src/check-main.ts --target node` makes it, and
`node <file> --person <address> -- <command>` runs it.
