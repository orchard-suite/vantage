.PHONY: check evals land proof

# The full check: typecheck, tests, sizes. It runs on the machine that lands
# and in CI before every release.
check:
	bun install --frozen-lockfile
	bun run build
	bun run check

# Every skill eval: each case runs against a stand-in hub of its own, or
# the suite's in evals/mocks/, and the program evals (VAN-0003) inside
# their budgets. They call a model with the lander's own
# Claude credential, so CI cannot run them; the landing check does, and the
# release verifies that check's proof. Their inputs are the skills, the
# evals, and the plugin's manifest and server config, so a landing that
# changes none of them has nothing new to judge. A run that passed is kept
# on this machine by the hash of exactly those inputs, so a landing retried
# because main moved under it does not judge the same skills and evals again.
# What changed is read against where this tree left main (the merge base),
# never against main as it is now: a landing that moves main while this
# check runs changes origin/main, and none of its changes are this tree's
# to judge.
# The committed seed of each case's scores is no input: refreshing it does
# not make a landing judge the skills again.
EVAL_INPUTS = skills evals evals-hub scripts/eval-hub.ts .claude-plugin .mcp.json ':(exclude)evals/baseline.json'
# Sprout's own cases (VAN-5042 point 21) run Sprout itself, the real engine
# on a real hub, and judge its kernel and tools. Their inputs are the cases,
# their runner, and the pin of Sprout's surface (packages/hub/src/sprout/evals/surface.json),
# which a test holds to the code: a change to Sprout's instructions or to a
# tool's name, description, or schema moves the pin, and so runs them.
SPROUT_INPUTS = packages/hub/src/sprout/evals scripts/sprout-eval.ts
# The plugin manifest's version belongs to the release, not to the evals: a
# release that lands while a landing waits rewrites it, and must not make the
# landing judge the same skills again. The pass is keyed by the manifest with
# its version left out.
EVAL_MANIFEST = .claude-plugin/plugin.json
EVAL_PASSED ?= $(HOME)/.cache/vantage/evals-passed
# The gate judges each case against its own recent scores, checks a low
# case again before it fails it, and on a pass records the scores on this
# machine, outside the tree, so the check never changes what it proves;
# evals/baseline.json seeds a case this machine has no scores for (VAN-5014).
# A run the machinery broke (a usage limit, a failed judge call) counts as
# none and its case runs again; a fault on that second look, or a suite cut
# short, stops the gate before it judges a case, with exit 75. Only the
# suites whose inputs changed run: the skills', Sprout's, or both.
# One gate runs on a machine at a time: a second landing's gate waits for
# the first to end, so no case is scored under another run's load.
evals:
	@base=$$(git merge-base HEAD origin/main); suites=""; \
	git diff --quiet $$base -- $(EVAL_INPUTS) || suites="$$suites --skills"; \
	git diff --quiet $$base -- $(SPROUT_INPUTS) || suites="$$suites --sprout"; \
	if [ -z "$$suites" ]; then \
		echo "evals: no skill, eval, or Sprout surface changed since this tree left origin/main"; \
	else \
		inputs=$$({ echo "$$suites"; git ls-files -s -- $(EVAL_INPUTS) $(SPROUT_INPUTS) ':(exclude)$(EVAL_MANIFEST)'; git show :$(EVAL_MANIFEST) | sed -E 's/"version": *"[^"]*"//'; } | git hash-object --stdin); \
		if [ -f "$(EVAL_PASSED)/$$inputs" ] && git diff --quiet HEAD -- $(EVAL_INPUTS) $(SPROUT_INPUTS); then \
			echo "evals: these skills and evals passed on this machine already ($$inputs)"; \
		else \
			bun scripts/eval-gate.ts $$suites \
				&& mkdir -p "$(EVAL_PASSED)" && touch "$(EVAL_PASSED)/$$inputs"; \
		fi; \
	fi

# Lands main: release-damnit land runs the config's check (make check evals) on
# exactly what lands and signs its proof, which the release verifies. From a
# worktree: make land BRANCH=<branch>.
land:
	release-damnit land $(BRANCH)

# The proofs that need a real Postgres (VAN-3006, VAN-3010, VAN-2009, VAN-0001), on a
# throwaway container; CI runs them on its own Postgres service. A proof is any
# test file that reads VANTAGE_TEST_DATABASE_URL, so a new one needs no edit here.
# A query PGlite accepts can still fail on Postgres (the driver binds arrays
# differently): code that writes typed arrays proves itself here.
PROOF_PORT ?= 55439
PROOFS = $(shell git grep -l VANTAGE_TEST_DATABASE_URL -- 'packages/*.test.ts')
proof:
	docker run -d --rm --name vantage-proof-pg -e POSTGRES_PASSWORD=proof -e POSTGRES_DB=proof -p $(PROOF_PORT):5432 postgres:17 >/dev/null
	until docker exec vantage-proof-pg pg_isready -U postgres -d proof >/dev/null 2>&1; do sleep 1; done
	VANTAGE_TEST_DATABASE_URL=postgres://postgres:proof@localhost:$(PROOF_PORT)/proof bun test --timeout 120000 $(addprefix ./,$(PROOFS)); status=$$?; docker stop vantage-proof-pg >/dev/null; exit $$status
