/** Keeps each failed call apart from its conversation: what broke, never what was asked. */
import type { Db } from '../../db/db.ts';
import type { Fail } from './describe.ts';
import { HUB_APP } from './act-name.ts';

export async function keepFails(db: Db, orgId: string, userId: string, fails: readonly Fail[], job: boolean): Promise<void> {
  if (!fails.length) return;
  await db.query(
    `insert into sprout_tool_fails (org_id, user_id, job, at, app, act, kind, code, fields, past, version)
     select $1, $2, $3, f.at::timestamptz, f.app, f.act, f.kind, f.code, f.fields, f.past, case when f.app <> '${HUB_APP}' then (select s.version from tool_switches s where s.org_id = $1 and s.template = f.app and s.is_on) end
       from jsonb_to_recordset($4::jsonb) as f(at text, app text, act text, kind text, code text, fields jsonb, past boolean)`,
    [orgId, userId, job, JSON.stringify(fails.map((f) => ({ ...f, at: f.at.toISOString(), code: f.code ?? null })))],
  );
}
