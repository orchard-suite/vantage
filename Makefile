.PHONY: check evals eval-schedule picture-schedule land proof scan

# The check: sizes, the typecheck, and tests. On the machine that lands it
# waits its turn in the landing line (scripts/turn.ts), then runs the tests
# the change reaches (scripts/test-reach.ts). GitHub runs every test on
# every push, in parts at once: make check PART=2/6. Vantage's reader for
# Tender (reader/) is a Go module of its own, checked with the first part.
check:
	@bun scripts/turn.ts $(MAKE) check-now

.PHONY: check-now
check-now: scan
	$(if $(filter-out 1/%,$(PART)),,cd reader && go vet ./... && go test ./...)
	bun install --frozen-lockfile
	bun run build
	bun run check $(if $(PART),--all --part $(PART))

# Makes the guide's films, by doing every task in guide/walks on a preview
# hub, and takes its pictures, from the lists beside them, so it is also the
# check that those tasks and screens still work: it names the step one
# stopped at. make films ONLY="plan-a-batch inbox" does the films and
# pictures named. It needs Chrome, ffmpeg, and node. What it makes is
# committed with the page that shows it, and one whose screen did not
# change keeps its file. The schedule takes them all again each day.
.PHONY: films
films:
	@mkdir -p out && bun run build > out/films-build.log 2>&1 || { cat out/films-build.log; exit 1; }
	@bun scripts/make-films.ts $(ONLY)

# The evals judge the plugin agents load, and never a landing (VAN-5047,
# VAN-5061): they call a model with the runner's own Claude credential,
# which CI does not hold, and a landing calls no model. Once a day the
# runner's machine judges main as it stands, whoever landed and however,
# and again within the hour when a fix lands while a case holds, judging
# only the held cases and what changed since (`make eval-schedule`
# installs that schedule, scripts/eval-schedule.ts). A builder never
# starts or waits on a run of main. `make evals` judges this checkout by
# hand, and moves nothing. Both go through scripts/eval-run.ts.
#
# A run judges only the cases a change touches (scripts/eval-pick.ts): a
# changed case, the cases that load a changed skill, the cases whose seed
# imports a changed world, or every case when what they share changed. The
# inputs are the skills, the wiring of the hooks, the evals and the eval hub
# that seeds each run a real hub, the plugin's manifest and server config,
# and, for Sprout's own cases (VAN-5042 point 21), the cases, their runner,
# and the pin of Sprout's surface. The cold reader's cases (VAN-0014) read
# the hub's own words, so the hub's code and the app's are their input, and
# theirs alone. The scripts the hooks run are plain code, proven by their
# tests on every landing, and no input. Neither is the manifest's version,
# the committed seed of each case's scores, or the guide. By hand the change is read against where this
# tree left main (the merge base); the daily run reads it against the last
# commit that passed on this machine, so a day's landings cost one run.
#
# The judge holds each case to its own recent scores and checks a low case
# again before it fails it (VAN-5014). On a pass it keeps the scores on this
# machine, outside the tree; evals/baseline.json seeds a case this machine
# has no scores for. A run the machinery broke (a usage limit, a failed
# judge call, a hub that could not be seeded) counts as none and its case runs again; a plugin case's fault on that second
# look, or a plugin suite cut short, stops the run before it judges a case, with
# exit 75. A fault of the hub's own cases never stops it, and every run keeps what it spent. One run works on a machine at a time: a second waits for the
# first to end, so no case is scored under another run's load.
#
# A pass moves the branch `evaluated`, which agents load, to the newest
# release whose plugin inputs passed and whose every test passed. The hourly
# schedule moves it too, so a release that changes no input waits for no run. A case of the plugin that stays low
# holds the branch and files one work item. A case of the hub's own (the
# cold reader's, Sprout's) holds nothing agents load: it files its own item. `make evals CASES="<case> ..."` judges the cases
# named, and `make evals CASES=--all` every case.
evals:
	@bun scripts/eval-run.ts $(CASES)

# The eval run's schedule on the runner's machine, which asks each hour for a run of main that is due (VAN-5061).
# `make eval-schedule NOW=1` also asks now.
eval-schedule:
	@bun scripts/eval-schedule.ts $(if $(NOW),--now)

# The daily retake of the guide's films and pictures on the runner's machine
# (scripts/picture-run.ts). `make picture-schedule NOW=1` also takes them now.
picture-schedule:
	@bun scripts/picture-schedule.ts $(if $(NOW),--now)

# Lands main: release-damnit land runs the config's check (make check) on
# exactly what lands and signs its proof, which the release verifies. It
# starts no eval run: the daily run judges what landed. From a worktree:
# make land BRANCH=<branch>. It holds its turn in the landing line from the
# merge to the push, so no other landing moves main under a check.
land:
	@bun scripts/turn.ts release-damnit land $(BRANCH)

# The proofs that need a real Postgres (VAN-3006, VAN-3010, VAN-2009, VAN-0001), on a
# throwaway container; CI runs them on its own Postgres service. A proof is any
# test file that reads VANTAGE_TEST_DATABASE_URL, so a new one needs no edit here.
PROOF_PORT ?= 55439
PROOFS = $(shell git grep -l VANTAGE_TEST_DATABASE_URL -- 'packages/*.test.ts')
proof:
	docker run -d --rm --name vantage-proof-pg -e POSTGRES_PASSWORD=proof -e POSTGRES_DB=proof -p $(PROOF_PORT):5432 postgres:17 >/dev/null
	until docker exec vantage-proof-pg pg_isready -U postgres -d proof >/dev/null 2>&1; do sleep 1; done
	VANTAGE_TEST_DATABASE_URL=postgres://postgres:proof@localhost:$(PROOF_PORT)/proof bun test --timeout 120000 $(addprefix ./,$(PROOFS)); status=$$?; docker stop vantage-proof-pg >/dev/null; exit $$status

# Security flaws: the scanner reads what this change adds, and laws/caliper.yaml
# says what stops it. A machine without code-scan says so and goes on.
scan:
	@if command -v code-scan >/dev/null; then code-scan; else echo "scan: code-scan is not installed here, so the code was not scanned" >&2; fi
