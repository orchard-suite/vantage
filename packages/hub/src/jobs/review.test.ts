/** Who reads the brief a reviewer grades a run by (VAN-3216): it holds the run's words, so only those who read the run itself. */
import { tell } from '../templates/fixture.ts';
import { expect, test } from 'bun:test';
import { ran, seeded } from './fixture.ts';
import { installJob } from './install-write.ts';
import { reviewBrief } from './review.ts';

const GOALS = { name: 'goals', title: 'Goals', version: 1, owner: 'lead@example.com', runs: 'personal', tools: 'journal: person', model: 'claude-model', tested: 'passed' };

test("a person's own run's brief is theirs alone: the space's owner reads none of its words", async () => {
  const { t, net, ada, bob } = await seeded();
  await tell(t.ctx, ada.principal.orgId, GOALS);
  const goals = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goals', people: ['bob@example.com'] });
  await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, event, sent_at) values ('f-g1', $1, $2, $3, 'run-g1', '{}', $4, now())", [ada.principal.orgId, goals.id, bob.principal.userId, JSON.stringify({ data: { install: goals.id, template: 'goals', mode: 'personal', run: 'run-g1', trigger: { on: 'nightly' }, acts: 'do' } })]);
  await ran(t.ctx.db, { install: goals.id, run: 'run-g1', state: 'done', cost: 0.1, summary: 'Noted the restore drill on its goal.' });
  expect((await reviewBrief(t.ctx, bob.principal, 'run-g1')).text).toContain('Noted the restore drill');
  await expect(reviewBrief(t.ctx, ada.principal, 'run-g1')).rejects.toMatchObject({ status: 404 });
});
