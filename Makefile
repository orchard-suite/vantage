.PHONY: check evals land proof

# The full check: typecheck, tests, sizes. It runs on the machine that lands
# and in CI before every release.
check:
	bun install --frozen-lockfile
	bun run --filter @vantage/viewer build
	bun run check

# Every skill eval: each case runs against a stand-in hub of its own, or
# the suite's in evals/mocks/, and the program evals (VAN-0003) inside
# their budgets. They call a model with the lander's own
# Claude credential, so CI cannot run them; the landing check does, and the
# release verifies that check's proof. Their inputs are the skills, the
# evals, and the plugin's manifest and server config, so a landing that
# changes none of them has nothing new to judge.
EVAL_INPUTS = skills evals .claude-plugin .mcp.json
evals:
	@if git diff --quiet origin/main -- $(EVAL_INPUTS); then \
		echo "evals: no skill or eval changed since origin/main"; \
	else \
		claude plugin eval . --runs 3 --concurrency 8 --judge-model sonnet --threshold 0.8 --ablation none --trust-plugin --no-publish; \
	fi

# Lands main: release-damnit land runs the config's check (make check evals) on
# exactly what lands and signs its proof, which the release verifies. From a
# worktree: make land BRANCH=<branch>.
land:
	release-damnit land $(BRANCH)

# The proofs that need a real Postgres (VAN-3006, VAN-3010, VAN-2009, VAN-0001), on a
# throwaway container; CI runs them on its own Postgres service.
PROOF_PORT ?= 55439
proof:
	docker run -d --rm --name vantage-proof-pg -e POSTGRES_PASSWORD=proof -e POSTGRES_DB=proof -p $(PROOF_PORT):5432 postgres:17 >/dev/null
	until docker exec vantage-proof-pg pg_isready -U postgres -d proof >/dev/null 2>&1; do sleep 1; done
	VANTAGE_TEST_DATABASE_URL=postgres://postgres:proof@localhost:$(PROOF_PORT)/proof bun test --timeout 120000 packages/hub/src/tracking/proof.test.ts packages/hub/src/db/postgres.test.ts packages/hub/src/restore/restore.test.ts; status=$$?; docker stop vantage-proof-pg >/dev/null; exit $$status
