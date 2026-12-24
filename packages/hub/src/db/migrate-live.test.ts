import { describe, expect, test } from 'bun:test';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectPostgres } from './postgres.ts';
import { silentLogger } from '../log.ts';
import { MIGRATIONS_DIR, migrate, readMigrations } from './migrate.ts';
import { backfillActivity } from '../tracking/active-backfill.ts';
import type { Db } from './db.ts';

const url = process.env['VANTAGE_TEST_DATABASE_URL'];
const ITEMS = 20_000;
const MIGRATORS = 5;

describe.if(Boolean(url))('migrating a hub that is serving', () => {
  test('several processes migrate at once while a mirror writes its items and the web reads them, and every one finishes', async () => {
    const admin = connectPostgres(url!, silentLogger);
    const name = `vantage_live_${Date.now().toString(36)}`;
    await admin.exec(`create database ${name}`);
    const target = new URL(url!);
    target.pathname = `/${name}`;
    const at = target.toString();
    // The hub as the release before left it: every migration before the one that dated items by their activity.
    const before = mkdtempSync(join(tmpdir(), 'vantage-live-'));
    for (const m of readMigrations().filter((x) => x.name < '0260_item_activity.sql')) copyFileSync(join(MIGRATIONS_DIR, m.name), join(before, m.name));
    const old = connectPostgres(at, silentLogger, { max: 4 });
    const migrators: Db[] = [];
    let stop = false;
    const failed: string[] = [];
    try {
      await migrate(old, silentLogger, before);
      await seed(old);
      // A mirror's run holds its mirror's row while it writes the items it brought, as an older pod does during a rollout.
      const writer = (async () => {
        for (let n = 0; !stop; n++) {
          await old
            .transaction(async (tx) => {
              await tx.query("update workspace_mirrors set net_at = now() where workspace_id = 'w'");
              await new Promise((r) => setTimeout(r, 30));
              await tx.query('update item_rows set title = title where id = $1', [`i${n % ITEMS}`]);
            })
            .catch((err: Error) => failed.push(`writer: ${err.message}`));
        }
      })();
      // The web reads items through the view all the while.
      const reader = (async () => {
        while (!stop) await old.query("select count(*)::int as n from items where org_id = 'o'").catch((err: Error) => failed.push(`reader: ${err.message}`));
      })();
      await new Promise((r) => setTimeout(r, 200));
      for (let i = 0; i < MIGRATORS; i++) migrators.push(connectPostgres(at, silentLogger, { max: 2 }));
      const runs = await Promise.allSettled(
        migrators.map(async (db) => {
          await migrate(db, silentLogger);
          await backfillActivity(db, silentLogger);
        }),
      );
      stop = true;
      await Promise.all([writer, reader]);
      expect(runs.filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason))).toEqual([]);
      expect(failed).toEqual([]);
      const [state] = await old.query<{ applied: number; waiting: number; held: boolean; owed: boolean }>(
        `select (select count(*)::int from schema_migrations where name = '0260_item_activity.sql') as applied,
                (select count(*)::int from item_rows where active_at is null) as waiting,
                (select attnotnull from pg_attribute where attrelid = 'item_rows'::regclass and attname = 'active_at') as held,
                (select read_all from workspace_mirrors where workspace_id = 'w') as owed`,
      );
      expect(state).toEqual({ applied: 1, waiting: 0, held: true, owed: true });
      const [dated] = await old.query<{ same: boolean }>('select bool_and(active_at = updated_at) as same from item_rows');
      expect(dated!.same).toBe(true);
    } finally {
      stop = true;
      for (const db of migrators) await db.close();
      await old.close();
      await admin.exec(`drop database ${name} with (force)`);
      await admin.close();
    }
  }, 120_000);
});

describe.if(Boolean(url))('the migrate command', () => {
  test('exits once its work is done when the hub has a read pool, and never queries a pool it closed', async () => {
    const admin = connectPostgres(url!, silentLogger);
    const name = `vantage_once_${Date.now().toString(36)}`;
    await admin.exec(`create database ${name}`);
    const target = new URL(url!);
    target.pathname = `/${name}`;
    const at = target.toString();
    const db = connectPostgres(at, silentLogger, { max: 2 });
    // Telemetry on, as in a cluster: the last metric export reads the database as the command ends.
    const otlp = Bun.serve({ port: 0, fetch: async (req) => (await req.arrayBuffer(), new Response('{}', { headers: { 'content-type': 'application/json' } })) });
    try {
      await migrate(db, silentLogger);
      // An ended Sprout turn that names a key and has not kept its things: the backfill resolves the key through the read pool.
      await db.query("insert into users (id, org_id, subject, email, display_name) values ('u', 'default', 'u', 'user@example.com', 'A user')");
      await db.query("insert into sprout_conversation_rows (id, org_id, user_id, seq, host) values ('c', 'default', 'u', 2, 'sandbox')");
      await db.query(`insert into sprout_events (conversation_id, seq, at, body) values ('c', 1, now(), '{"kind":"text","turn":"t","block":0,"delta":"See SHOP-1."}'), ('c', 2, now(), '{"kind":"turn.ended","turn":"t"}')`);
      const run = Bun.spawn([process.execPath, new URL('../main.ts', import.meta.url).pathname, 'migrate'], {
        env: {
          PATH: process.env['PATH'] ?? '',
          DATABASE_URL: at,
          DATABASE_READ_URL: at,
          PUBLIC_URL: 'http://localhost',
          SESSION_SECRET: 'a'.repeat(64),
          SECRETS_KEY: Buffer.alloc(32, 1).toString('base64'),
          AUTH_MODE: 'proxy',
          BLOB_DRIVER: 'fs',
          BLOB_ROOT: mkdtempSync(join(tmpdir(), 'vantage-once-')),
          OTEL_EXPORTER_OTLP_ENDPOINT: `http://localhost:${otlp.port}`,
        },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [out, err, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
      expect({ code, ended: (out + err).includes('CONNECTION_ENDED') }).toEqual({ code: 0, ended: false });
      const [kept] = await db.query<{ n: number }>("select count(*)::int as n from sprout_events where conversation_id = 'c' and body->>'kind' = 'turn.things'");
      expect(kept!.n).toBe(1);
    } finally {
      otlp.stop(true);
      await db.close();
      await admin.exec(`drop database ${name} with (force)`);
      await admin.close();
    }
  }, 60_000);
});

/** One organization, one workspace with a live Jira mirror, and the items it brought. */
async function seed(db: Db): Promise<void> {
  await db.query("insert into orgs (id, name, slug) values ('o', 'Acme', 'acme')");
  await db.query("insert into workspaces (id, org_id, kind, name, slug) values ('w', 'o', 'team', 'Shop', 'shop')");
  await db.transaction(async (tx) => {
    // The kind and its key series are no part of what this proves; their references are left unchecked.
    await tx.exec('set local session_replication_role = replica');
    await tx.query("insert into workspace_mirrors (workspace_id, org_id, kind_id, tracker, site, project, mapping, live) values ('w', 'o', 'k', 'jira', 'https://tracker.example.com', 'SHOP', '', true)");
    await tx.query(
      `insert into item_rows (id, org_id, kind_id, workspace_id, number, key, title, state, class, position, state_since, created_at, updated_at, series_id)
       select 'i' || n, 'o', 'k', 'w', n, 'SHOP-' || n, 'Item ' || n, 'open', 'in-progress', n, now(), now() - make_interval(days => n % 300), now() - make_interval(days => n % 90), 's'
         from generate_series(0, $1::int - 1) n`,
      [ITEMS],
    );
  });
}
