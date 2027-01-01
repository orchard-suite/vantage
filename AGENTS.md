# Vantage

Code-first diagrams with human-grade layout. Read `README.md` for the shape
of the repository and `docs/agent-guide.md` for the language.

This repository is public and estate-neutral. Every name in a test, an
example, or a doc comes from the fixture world:
https://github.com/orchard-suite/hedge/blob/main/docs/fixtures.md.

## Docs and decisions

`vantage.yaml` at the root points at this repository's diagram set, its
pages, and its decision records in a Vantage hub; the estate's repository
map says which hub. Read the records in its `decisions` registry before
changing the code they govern; `VAN-NNNN` in a comment or a doc cites one.
A decision that shapes how Vantage is built gets a record there, never a
file here. A change to code a box's evidence cites moves that tie in the
same pass.

## Working here

- Bun monorepo. `bun install`, `bun run build` (viewer bundle), `bun run check`
  (typecheck, tests, file-size gate). Tests sit next to their source.
- `bun run test` runs the test files your change reaches
  (`scripts/test-reach.ts`): a changed test, the tests that import a
  changed file themselves, and the tests that name it. A shared folder
  reaches nothing: GitHub runs every file on every push. It reads the
  change against `origin/main` and lists each file it picked and why.
  `bun run test --all` runs every file. `bun run check` runs the typecheck
  beside the tests, and takes the same arguments. The files are split
  across four processes (`scripts/test.ts`), balanced by what each cost on
  the last run. A run that names no file is as big as a landing's, so it
  waits its turn in the landing line (Delivery). A run of named files is
  one process, and takes one of four places kept for those
  (`scripts/test-slots.ts`), so it never waits for a big run. While you
  build, name the files; `make land` runs the rest. Files run at the same time,
  so a test file never shares a fixed port, path, or database with
  another; the real-Postgres proofs that share `VANTAGE_TEST_DATABASE_URL`
  stay in one process. Run tests only through `bun run test <files>`: a
  bare `bun test` takes no place. The speed bench waits its turn
  in the landing line, then takes every place for the two to four minutes
  it works, so nothing is measured beside a landing.
- Every hub test runs on a real Postgres, of the major version production
  runs: one server for the whole machine, which the first test process
  starts and the last run stops (`packages/hub/src/db/test-server.ts`).
  Its programs are downloaded once, against a pinned hash, into
  `~/.cache/vantage/test-postgres`; nothing needs Docker. Each test has a
  database of its own on it. Only the evals, and the
  count of trips to the database, still run a hub on Postgres in memory
  (`packages/hub/src/scratch.ts`).
- The layout engine is the product. A change to `packages/layout` is verified
  by rendering `examples/*/*.vantage.yaml` to PNG and looking at the pictures,
  not only by the metrics. `bun packages/cli/src/main.ts render <file>
  --format png --out out/<name>`.
- The authoring guide in `docs/agent-guide.md` is what the MCP server hands to
  agents. Keep it true to the engine: a behaviour change lands with its guide
  change in the same commit.
- Vantage's own user guide is `guide/` (VAN-5098), and it ships in the
  release. A change to what a person sees or can do lands with the change
  to its guide page in the same landing: `guide/guide.vantage.yaml` names
  each feature's page, and `guide#a-guide` says how a page is written: it
  teaches, the basics first and every detail after, with a picture under
  each step and part it explains. A new door (a route, a page, a tool, a command, a job) goes under its
  feature in `orrery.yaml`, and a new feature gets a page, or its part
  of the page it belongs to:
  `scripts/doors.test.ts` and `scripts/guide.test.ts` name what is
  missing. A task a film shows is a walk in `guide/walks/`. The films and
  pictures are kept in the repository: take the ones your change adds or
  changes with `make films ONLY="<name> ..."`, look at them, and commit
  them with the page. `scripts/guide.test.ts` refuses a landing whose page
  shows one that was never taken, and nothing waits for one after that. It
  stands at one moment on any machine and any day (`MOMENT` in
  `scripts/preview-still.ts`), and one whose screen did not change keeps its
  file. Once a day the runner's machine takes them all again
  (`make picture-schedule`, `scripts/picture-run.ts`), lands the ones
  whose screen changed, and proposes one work item for what it could not
  take. A builder never starts that run and never waits for it.
- Every size lives in `packages/layout/src/style.ts`. Every color, radius,
  shadow, and motion value lives in `packages/render/src/tokens.ts` (the
  chrome and the hub pages) and `packages/render/src/theme.ts` (the
  picture). Do not scatter constants; `scripts/one-home.test.ts` fails on
  one that lives elsewhere, and `scripts/motion.test.ts` on an animation
  that never stops.
- Files stay under 600 lines; `scripts/check-file-sizes.sh` enforces it.
- Golden layouts: `packages/layout/goldens/*.json` hold a signature per
  example view. A layout change that moves anything fails `bun run test` until
  you look at the pictures and run `bun run goldens`. Refresh goldens in the
  same commit as the engine change.
- `docs/spec.md` is the plan of record for the platform. A requirement that
  changes lands with its spec change.
- The agent is the first consumer (VAN-0002). A tool, an
  answer, or a line of instruction is designed for the agent that pays
  for it: an answer has a size limit and names the call that reads more,
  a write sends what changed, and a file never passes through the model.
  A new kind of content brings a text form and an outline, never its own
  read and write tools (VAN-5002). The one exception is the journal
  contract's six tools, which an outside contract names (VAN-5015).
- Tracked work is `packages/hub/src/tracking/`. An item's state changes
  only by appending an event through `store.ts`, and one fold in
  `state.ts` turns events into state; a new kind of change is a new event
  type, never a column the history cannot explain (VAN-3006).
  `items` is a view of `item_rows` that leaves a discarded item out
  (VAN-3109), so every read hides one with no condition of its own. The
  store writes `item_rows`, and a lookup by key reads it; a new column
  goes on `item_rows`, and the view is made again with it.
  Every move passes the one gate in `gate.ts`. A feature callers need is a
  change to the nine verbs (VAN-5001); moving an item route's
  shape means `VANTAGE_WRITE_CONTRACT=1` on purpose, with a new version.
- A builder starts only for someone who may start builders in the item's
  space (VAN-2045). `packages/hub/src/starters.ts` is the one rule: a new
  way to start work gives the item a go, which the check judges, or asks
  `startReach` itself. A role never answers it.
- A Sprout conversation follows the same rule (VAN-5029):
  `sprout_conversations` is a view of `sprout_conversation_rows` that
  leaves out one its person deleted but the organization keeps as a
  record, so every read of a person's own conversations hides it with no
  condition of its own. Only the compliance reader
  (`packages/hub/src/sprout/record-reader.ts`) and the clean-up read
  `sprout_conversation_rows`; a new column goes there, and the view is
  made again with it.
- A job's turns follow the same rule: `sprout_turns` is a view of
  `sprout_turn_rows` that leaves out a turn with a `run`, so every read of
  people's use and allowance hides a job's. Only the Jobs room reads
  `sprout_turn_rows`, and the store writes it.
- A migration that adds a column a read filters on, to a table that holds
  rows, ends by analyzing that table. Until it is analyzed the column has no
  statistics, and the planner guesses that almost no row passes the filter.
- A migration that locks more than one table a live hub writes (a
  trigger, an `alter`, a `lock`) names every one on a `-- locks:` line,
  in the order a write takes them. The runner takes them all before the
  migration runs and gives way to a live write rather than make it lose a
  deadlock; a step that locks a table it did not name fails
  (`packages/hub/src/db/migrate.ts`).
- Every hub tool passes `packages/hub/src/mcp/client-schema.test.ts`
  (VAN-5016). A tool that only reads goes in `READS`
  (`packages/mcp/src/catalog.ts`). A change to a write tool's name,
  description, or schema resets every person's approval of it: move its
  pin with `VANTAGE_WRITE_PIN=1` on purpose, and say so in the commit.
- Connectors and publish targets are plugin interfaces
  (`packages/connectors/src/connector.ts`, `packages/publish/src/target.ts`).
  A new source or destination is one file plus fixture tests; never a special
  case in the hub.
- `reader/` is Vantage's reader for Tender, a Go module of its own
  (`github.com/orchard-suite/vantage/reader`). Commit its changes scoped
  `reader`: they release as `reader/v<version>`, and Tender takes that
  release. Its report and `ComputerReport`
  (`packages/hub/src/sprout/room/computers.ts`) are one contract, held by
  `reader/testdata/report.json` on both sides: a field one side adds is a
  new report version.
- `packages/host/src/runner.json` pins the runner (`graft-runner`) the hub
  needs on a person's machine; whoever holds the machine's line brings an
  older one up to it. A change that leans on something only a newer runner
  does moves the pin in the same landing (`bun scripts/runner-pin.ts
  <version>`). A new release of the runner alone never moves it.
- A secret a person types on a step card goes to a store outside the hub
  (VAN-2044): `packages/hub/src/drop/drop.ts` is the interface, and a new
  store is one file beside it. The hub writes a value in and can take it
  away; it never reads one back, and no event, note, audit line, or log
  line may carry one.
- The top third of a page is its most important part (VAN-5067). Only
  what the page exists to show goes there: help, setup, and
  explanations go below it, in a menu, or in a popover. An alert, a
  notice, or a mode such as Customize is one line (an icon, a sentence,
  at most one act, and a close); its color carries the emphasis, never
  its size. A mode's controls sit on the page's header line, not on a
  row of their own. At most three lines sit above it: a title, a line of
  facts, and a line of controls. `packages/app/page-tops.json` lists every
  page, what it is for, and where that starts, and
  `packages/app/src/page-tops.test.ts` opens each on a preview hub at two
  widths and fails when a change adds to a page's top or draws a view that
  is not listed. Put the addition below, in a menu, or on a line already
  there. A new page gets its `path`, `view`, `for`, and `at`, then
  `PAGE_TOPS=write bun test packages/app/src/page-tops.test.ts`. Never
  raise a count by hand. A page over the limit names the item that will
  fix it in `owed`.
- Sprout's chat began as T3 Code's chat, rewritten here on this app's
  stack, the hub's protocol, and the tokens (VAN-5026). Its feature list is
  Sprout's own now (VAN-5042 point 20): T3 Code is a tool for people who
  write code, and Sprout is for people who run a business, so T3 is read
  for fixes to the features Sprout has and for ideas, never held to.
  `scripts/t3-sync/features.ts` is the list: each feature, the upstream
  files that are its evidence, each skip with its reason, and each feature
  kept only for people who write code. A feature T3 Code never had is in
  `scripts/t3-sync/own.ts`: it names the record that decided it in place
  of upstream files, and the files here that build it. Read a feature's upstream files
  before you change it, port its tests as this chat's tests, and port its
  pure logic as it stands where it imports nothing of T3's own stack. A
  file's first lines say what it matches and the upstream commit it
  matched: `// upstream: t3code <feature id>@<full commit>` claims a
  feature, and `// upstream: t3code <path>@<full commit>` ports one file
  as it stands. `bun run t3-sync [--diff]` writes `out/t3-sync/report.md`:
  each upstream commit to a feature we have since the commit it matched,
  sorted three ways (a fix or a security fix to a feature Sprout has, a
  change that helps every user, not ours), what moved since the last run,
  and where chat interfaces are going. It holds the chat to no score.
  Judge each commit once in `scripts/t3-sync/judged.ts`; a fix that
  applies names its work item, and the header moves past it once it is
  ported. An upstream file no feature claims is fixed in the list, never
  left. T3 Code's MIT notice ships with the chat.
- No em dashes or en dashes in text a person reads: docs, guide, viewer strings.
- The app never talks about itself (VAN-0006): no page, message, or help
  page tells people what admins can see, that looking is logged, or what
  Vantage keeps about them, or says why Vantage is built as it is. A
  mockup and a question follow it too: never fold such a notice into
  another choice
  (`guide#the-apps-own-words`).

## Tests

A test owns its place, as a feature does (VAN-5065). More tests is not
better: every session pays for every test, on every landing.

- A feature's build never measures speed (VAN-0020): no bench task, no
  bench run, no fill, no budget, and no speed line in its Done when. The
  bar is every surface's budget. Speed is a side lab. A speed fix is
  worked on your own machine, on made-up data the size of a busy hub,
  trace first: `bun scripts/bench/speed.ts --trace --only <surfaces>`
  has one person load each surface and prints why it is slow (each
  request's trips and parts, the database's own time, the costliest
  statements, each budget it misses) in under a minute. Trace, change,
  trace again: the budgets say what to cut next, and they guide, never
  gate. `bun scripts/bench/speed.ts [--only <surfaces>]` loads them with
  200 people and answers with one number, the worst p99, which decides
  whether the fix is done against the bar, and the `speed` climb
  (`.climb/speed.json`, `SPEED_ONLY=<surfaces>`) scores every try with
  it. Speed is measured only on your own machine, never on a copy of a
  hub in use. The witness is the busiest hub's own load ledger (`bun
  scripts/bench/witness.ts`), and the speed pass (`analyze-performance`)
  runs when a person asks, and builds nothing.
  Each speed part is built by its own builder conversation.
- Proof is not a kept test. While you build, prove the change any way
  that works: a script, a test you throw away, a picture, a run of the
  app. Say what you proved on the item. Keep a test only when it passes
  the bar.
- The bar. A kept test catches a break that is likely, that the types,
  the gates, and the tests already here would miss, and that a person or
  an agent would hit. Or it guards what is costly to get wrong: access
  and secrets, lost or damaged data, a migration, the event history, a
  contract another program calls (the nine verbs, the hub's tools, the
  connector and publish interfaces), a run that would hang. Its title
  names the break.
- Not kept: a test that a thing draws or exists, one that repeats what a
  type promises, one that checks a stand-in was called the way the code
  calls it, a copy of wording, an edge nobody would hit. Look and feel is
  proven by a picture on the item, never by a test of markup. The layout
  goldens stay: the layout engine is the product.
- A witness test (`*.witness.test.ts`) guards a costly look, such as
  seeding every eval hub, that GitHub's run of every file catches minutes
  after a push. A landing runs it only when the change edits it or a file
  it imports itself, other than the harness (`scripts/test-reach.ts`).
  Everything else a landing reaches still runs. The 10 second limit below
  is for what landings run, so it holds no witness test.
- Add to what is there. A new case goes into the test that already covers
  that part, as another line, before a new test, and a new test goes into
  a file that is there before a new file.
- A hub test starts from a world. `world(build)` in
  `packages/hub/src/testing.ts` seeds a hub once in a process, through the
  hub's own doors, and hands each test a hub that holds exactly those
  rows and files, on a database the pool wiped
  (`packages/hub/src/db/test-pool.ts`). `build` answers plain data
  (tokens, ids), which each test reads as `made`. A test passes its own
  wiring (a fetch, connectors, env) when it asks: `shop({ fetch })`.
  `bare()` is the hub nothing was written to, for a test that makes the
  few rows it reads. Never seed a hub again in every test: that is what
  made the old suite slow. Logic that needs no hub is tested as a plain
  function, with no hub.
- A test never changes the schema. The pool throws away a database whose
  schema a test changed, and the next test pays for a new one.
- A test file has a limit: 10 seconds of its process's own time on a fast
  core (`scripts/test-cost.ts`); what Postgres does for it is not in it. The run measures a file over it again, by
  itself, and fails on one that stays over. Split
  nothing to get under it: seed once, test the function, or drop the
  cases that do not pass the bar. `scripts/test-over-limit.txt` lists the
  files from before the limit; a file leaves the list when it is rebuilt,
  and nothing is added to it.
- No test waits on the clock, holds a thing to a number of milliseconds,
  or runs again to pass.

## Delivery

Agents push to main and land with `make land` (`make land BRANCH=<branch>`
from a worktree): it runs `release-damnit land`, which runs the config's
check (`make check`) on exactly what lands and signs a landing proof
that the release verifies. Landings on one machine take turns, one at a
time, first come, first served (`scripts/turn.ts`): `make land` waits in
the line, says how many are ahead, and starts by itself. Its turn runs
from its merge with main to its push, so no other landing moves main under
its check. Leave a landing that waits running; stopping it and starting
again goes to the back of the line. A landing whose branch no longer merges
with main leaves the line at once and names the files: merge main, settle
them, and start it again within 30 minutes, and it keeps its place.
CI verifies that proof and builds at once,
through the pipeline kit (`orchard-suite/pipelines`, at `@v2`). The
landing's check runs the tests the change reaches; GitHub runs every test
(`.github/workflows/test.yml`, `make check PART=n/6`), in six parts at
once on its hosted runners, on every pull request, and on every push to
main as a witness in a run of its own, so the release run never waits for
it; a red witness is fixed forward. A green witness moves the branch
`proven` to the release cut from its commit (`.github/workflows/proven.yml`).
A hub people work from follows `proven`, never `released`, so it never
takes a release whose full test run failed. A landing calls no model (VAN-5047): the evals judge the plugin
agents load, never a landing, and they judge main once a day (VAN-5061),
whoever landed and however. `make land` starts no eval run. The runner's
machine keeps a schedule (`make eval-schedule`, `scripts/eval-schedule.ts`)
that asks `scripts/eval-run.ts --main` each hour, and a run of main starts
only when one is due: once a day, so a day's landings cost one run, and
again when a change to what the plugin carries lands while a case holds.
That run judges only the held cases and the cases changed since they
fell, so a fix frees the branch within the hour, and nobody starts it.
A builder never starts a run of main and never waits on one: nothing it
ships waits on the evals, and `--main` starts nothing that is not due. A
builder judges by hand only the case it writes or fixes, by name. The run
keeps the machine awake while it works. The run judges main in a tree of its own, with main's own code, on
the runner's Claude credential, which CI does not hold. It picks only the
cases the change touches since the last commit that passed
(`scripts/eval-pick.ts`): a changed case, the cases that load a changed
skill (a case names its skill in a `tool_used` grader on the `Skill`
tool), the cases whose seed imports a changed world, or every case when
what they share changed (the wiring of the hooks, the plugin's manifest
or server config, the eval hub). The scripts the hooks run are plain code:
each has a test that every landing runs, and they are no input. The guide
is no input. The hub's own code and the app's are an input of the cold
reader's cases alone (below): for every other case a hub change is judged
with the next input that changes, or by hand. No case picked is a pass
with no model call. Agents load the branch `evaluated`: it moves,
forward only, to the newest release whose plugin inputs passed and whose
every test passed (`proven`). It moves after a run and each hour, so a
release that changes no plugin input waits for no run. A
case of the plugin that stays low holds the branch and proposes one work item to the
roadmap, which its owner accepts in one press; the next change to what the plugin carries is judged again.
A case of the hub's own (the cold reader's, Sprout's) that stays low holds
nothing agents load: it proposes one item of its own, kept while it stays
low, and the branch moves (VAN-5047). The run keeps
its state, each run's cases, scores, time, and cost (`runs/`), its logs,
its reports, and the tree it runs in (`trees/`, never the system's temporary folder, which macOS empties of old files each night while the daily run works) in `~/.cache/vantage/eval-run/`. `make evals` judges a
checkout by hand, the same way, against where it left `origin/main`, and
moves nothing; `make evals CASES="<case> ..."` judges the cases named, and
`CASES=--all` every case. One run works on a machine at a time; a second
waits for the first to end. The judge (`scripts/eval-gate.ts`) fails a
case only when it stays below its own recent scores (VAN-5014). A fault of
the machinery (the Claude usage limit, a failed API or judge call, a
hub the eval hub could not seed) is never a score: the run counts as none
and its case runs again. A fault of a plugin case on that second look, or
a plugin suite cut short, stops the run before it judges a case; it keeps
no score, moves nothing, and exits 75, and the next run judges the same
change. A fault of the hub's own cases, even a crash of their whole suite,
never stops the run: a case of theirs that finished no run is not judged.
Every run keeps what it spent, a stopped one too. The judge keeps each
case's scores on the runner's machine, in
`~/.cache/vantage/eval-scores.json`, and never writes the
tree; `evals/baseline.json` is only the seed for a case that file lacks. Every case in
`evals/` runs on a real hub, never a stand-in: the judge starts the eval
hub (`scripts/eval-hub.ts`), and each run's scaffold asks it for a hub of
its own, in memory, seeded by the `seed.ts` beside the case. A seed
builds its world from `evals/worlds/` (the shop, its floor of agents at
work, its payments program), through the hub's own tools, so a world
cannot say what a hub would not. The plugin's own MCP server talks to
that hub, so a tool call costs no model call. A run has no disk and no
shell, and starts no helper agent, so a case acts through the hub's
tools; a case that must write a file lists `Write`. The eval hub keeps
the run's calls (`.hub/calls.md`), and the plugin's stop hook keeps each
reply the person would read (`.hub/reply.md`), for the graders. Each
run's hub is a process of its own that ends when the run's session
closes; one that falls over is a fault of its case, never a score. A grader
names the keys the seed's items take, and the seed fails when the hub
files another. An exact rule (no dash in a reply, a call that was made)
is a `regex` or `tool_used` grader; a judge reads only what needs
judgment, and fails a reply only on something it says it did. `bun scripts/eval-hub-try.ts <case> '<tool> <json>'`
seeds a case's hub and shows what it answers, before a model reads it.
A new program job
adds its eval, tagged `program`, with a call budget in its graders.
Sprout's own cases live in `packages/hub/src/sprout/evals/cases/`, one
file each, listed in its `index.ts` (VAN-5042 point 21). The runner beside
them serves a hub in memory seeded for each run, with every chat on its
shared host, and runs Sprout on the runner a sandbox runs, Graft's
`graft-runner`, as a plain process (`evals/host.ts`): it is handed what
the hub hands a sandbox, Sprout's instructions and its tools. The machine
that runs the evals needs `graft-runner` on its path, or `GRAFT_RUNNER`
naming it. An eval run calls it, through `scripts/sprout-eval.ts` on the
runner's Claude credential, judged like any case. A saved instruction text runs no eval: it is live at once. An eval run
picks them when a case, the runner, or
`packages/hub/src/sprout/evals/surface.json` changed. That file pins
Sprout's kernel and every tool it holds; a change to either fails
`packages/hub/src/sprout/surface.test.ts` until you move the pin on purpose
(`VANTAGE_SPROUT_PIN=1 bun run test surface`), which makes the next eval
run judge Sprout's cases. Each case names a call budget.
The cold reader's cases live in `scripts/cold/cases/`, one file each,
listed in its `index.ts` (VAN-0014 points 5 and 10). Each reads a card or
a page of the hub as text on the shop world: the item page with an open
question, the Inbox, Today, and each question the hub writes itself
(`packages/hub/src/tracking/hub-question-lines.ts`; a new hub question
adds its case). A page is read as a phone's screen shows it: the hub is
served to a headless Chromium, the app draws the page with its own
styles, and only what that screen shows is read, with the line where its
first screen ends (`scripts/cold/screen.ts`,
`packages/app/src/testing/screen-text.ts`). Playwright drives that
browser from a Node process of its own (`scripts/cold/phone.ts`): under
Bun its link to the browser now and then stops answering, so the machine
that runs the evals needs `node` on its path. The judge answers each of
the reader's points on its own, and the verdict follows from the points:
a point fails only on words the page truly has, or a fact it says is
missing, and a page's first screen is counted from the lines the judge
names before its data (`packages/hub/src/desk/cold-judge.ts`). One call judges it, by the one file that holds the cold reader's
instructions, `packages/hub/src/desk/cold-reader.md`, which Explain writes
by too. An eval run calls them through `scripts/cold-eval.ts`, judged like
any case, and picks them when the hub's code, the app's, or a case
changed, so a day main moved is a day they run. `old-who-owns-card` is the
card that must fail: it fails its case when the judge passes it.
`bun scripts/cold-eval.ts --text <case>` shows what the judge would read,
with no model call. After it judged main, the daily run reads the day's
cards from agents (`scripts/cold-cards.ts`) on the hub the runner is
signed in to: each open card an agent wrote is judged once, and one that
fails is a miss against its writer. A fault there is never the run's.
