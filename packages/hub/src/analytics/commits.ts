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
}

/** The commits of these changes that count: those on a default branch, with a landing time. */
export function countedCommits(changes: readonly Changes[]): CountedCommit[] {
  return changes.flatMap((c) =>
    c.counted
      ? c.commits.flatMap((k) => {
          if (!k.at) return [];
          const email = k.author?.email?.trim().toLowerCase();
          return [{ repository: c.repository, sha: k.sha, at: k.at, ...(email ? { email } : {}), ...(k.author?.name ? { name: k.author.name } : {}) }];
        })
      : [],
  );
}

/** Keeps the commits of a batch that count, each once, and counts the days the new ones landed on again; answers how many were new. */
export async function keepCommits(db: Db, source: Pick<SourceRow, 'id' | 'org_id' | 'workspace_id'>, changes: readonly Changes[]): Promise<{ kept: number; days: number }> {
  const commits = countedCommits(changes);
  if (!commits.length) return { kept: 0, days: 0 };
  const rows = await db.query<{ day: string }>(
    `insert into repository_commits (org_id, repository, sha, at, author_email, author_name, workspace_id, source_id)
     select $1, c.repository, c.sha, c.at, c.email, c.name, $2, $3 from jsonb_to_recordset($4::jsonb) as c(repository text, sha text, at timestamptz, email text, name text)
     on conflict (org_id, repository, sha) do nothing
     returning to_char((at at time zone $5)::date, 'YYYY-MM-DD') as day`,
    [source.org_id, source.workspace_id, source.id, JSON.stringify(commits), timeZone()],
  );
  const days = await recountDays(db, source.org_id, rows.map((r) => r.day));
  return { kept: rows.length, days };
}
