import { describe, expect, test } from 'bun:test';
import { migrate } from '../db/migrate.ts';
import { connectPostgres } from '../db/postgres.ts';
import { silentLogger } from '../log.ts';
import { DEFAULT_ORG } from './authenticate.ts';
import { ensureUser } from './identity.ts';

const url = process.env['VANTAGE_TEST_DATABASE_URL'];

describe.if(Boolean(url))('a sign-in on a real Postgres', () => {
  test("a new person's first requests, all at once on many connections, make one person, and one first admin", async () => {
    const db = connectPostgres(url!, silentLogger, { max: 12 });
    await db.exec('drop schema public cascade; create schema public;');
    await migrate(db, silentLogger);
    const signIn = (subject: string) => ensureUser(db, silentLogger, DEFAULT_ORG, { subject, email: `${subject}@example.com`, name: subject });
    // Ada's first page and its reads arrive together, beside Bob's.
    const made = await Promise.all([...Array.from({ length: 8 }, () => signIn('ada')), ...Array.from({ length: 4 }, () => signIn('bob'))]);
    expect(new Set(made.map((m) => m.user.id)).size).toBe(2);
    const rows = await db.query<{ subject: string; system_role: string | null }>('select subject, system_role from users where org_id = $1 order by subject', [DEFAULT_ORG]);
    expect(rows.map((r) => r.subject)).toEqual(['ada', 'bob']);
    expect(rows.filter((r) => r.system_role === 'platform').length).toBe(1);
    const spaces = await db.query<{ n: number }>("select count(*)::int as n from workspaces where org_id = $1 and kind = 'personal'", [DEFAULT_ORG]);
    expect(spaces[0]?.n).toBe(2);
    await db.close();
  });
});
