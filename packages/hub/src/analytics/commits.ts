/**
 * Commits counted by person and day (VAN-3098). A git connector's batch
 * says which branch is a repository's default; every commit on it is kept
 * once, with its author and the workspace of the connector that read it,
 * whether or not it names an item. The days new commits landed on are
 * counted again at once, so the `commit` facts follow the read. Which
 * person a commit counts for is worked out in the count, from the
 * addresses people are known by (their sign-in, an admin, or a git
 * identity their catalog entry lists), so a person learned later counts
 * their earlier commits at the next recount.
 */
import type { Changes } from '@vantage/connectors';
import type { Db } from '../db/db.ts';
import { timeZone } from '../day.ts';
import { recountDays } from './count.ts';
import type { SourceRow } from '../sources/repo.ts';

/** A commit as counted: its repository, hash, when it landed, and its author's email in lower case. */
export interface CountedCommit {
  readonly repository: string;
  readonly sha: string;
  readonly at: string;
  readonly email?: string;
  readonly name?: string;
  /** Its first line, and the items it names. */
  readonly title?: string;
  readonly work: readonly string[];
}

/** The commits of these changes that count: those on a default branch, with a landing time. */
export function countedCommits(changes: readonly Changes[]): CountedCommit[] {
  return changes.flatMap((c) =>
    c.counted
      ? c.commits.flatMap((k) => {
          if (!k.at) return [];
          const email = k.author?.email?.trim().toLowerCase();
          return [{ repository: c.repository, sha: k.sha, at: k.at, ...(email ? { email } : {}), ...(k.author?.name ? { name: k.author.name } : {}), ...(k.title ? { title: k.title } : {}), work: k.work ?? [] }];
        })
      : [],
  );
}

/** Counts who commits to each repository again, from the commits kept: those named, or, on the nightly run, all of them. */
export async function countAuthors(db: Db, orgId: string, repositories?: readonly string[]): Promise<void> {
  await db.query(
    `insert into repository_authors (org_id, repository, email, name, commits, first_at, last_at, workspace_id)
       select org_id, repository, author_email, (array_agg(author_name order by at desc) filter (where author_name is not null))[1], count(*), min(at), max(at), (array_agg(workspace_id order by at desc))[1]
         from repository_commits where org_id = $1 and author_email is not null and ($2::text[] is null or repository = any($2::text[])) group by org_id, repository, author_email
     on conflict (org_id, repository, email) do update set name = excluded.name, commits = excluded.commits, first_at = excluded.first_at, last_at = excluded.last_at, workspace_id = excluded.workspace_id
       where (repository_authors.commits, repository_authors.last_at) is distinct from (excluded.commits, excluded.last_at)`,
    [orgId, repositories ?? null],
  );
}

/** Keeps the commits of a batch that count, each once, and counts the days the new ones landed on again; answers how many were new. */
export async function keepCommits(db: Db, source: Pick<SourceRow, 'id' | 'org_id' | 'workspace_id'>, changes: readonly Changes[]): Promise<{ kept: number; days: number }> {
  const commits = countedCommits(changes);
  if (!commits.length) return { kept: 0, days: 0 };
  // One kept before its words were (VAN-3201) takes them the next time it is read.
  const told = await db.query<{ day: string; fresh: boolean }>(
    `insert into repository_commits (org_id, repository, sha, at, author_email, author_name, workspace_id, source_id, title, work)
     select $1, c.repository, c.sha, c.at, c.email, c.name, $2, $3, c.title, c.work from jsonb_to_recordset($4::jsonb) as c(repository text, sha text, at timestamptz, email text, name text, title text, work text[])
     on conflict (org_id, repository, sha) do update set title = excluded.title, work = excluded.work where repository_commits.title is null and excluded.title is not null
     returning (xmax = 0) as fresh, to_char((at at time zone $5)::date, 'YYYY-MM-DD') as day`,
    [source.org_id, source.workspace_id, source.id, JSON.stringify(commits), timeZone()],
  );
  const rows = told.filter((r) => r.fresh);
  if (rows.length) await countAuthors(db, source.org_id, [...new Set(commits.map((c) => c.repository))]);
  const days = await recountDays(db, source.org_id, rows.map((r) => r.day));
  return { kept: rows.length, days };
}
