/**
 * What an item waits on at a forge: the release that will carry a commit,
 * `release:<host/owner/name>@<sha>`, or the pipeline that commit runs,
 * `pipeline:<host/owner/name>@<sha>`. The commit names it, never a tag or
 * a run id, so a wait is linked before either exists.
 */
export interface ShipTarget {
  readonly what: 'release' | 'pipeline';
  /** host/owner/name, as the git connector names it. */
  readonly repository: string;
  readonly sha: string;
}

export function parseShipTarget(target: string): ShipTarget | undefined {
  const m = /^(release|pipeline):([^@\s]+\/[^@\s]+)@([0-9a-fA-F]{7,64})$/.exec(target.trim());
  return m ? { what: m[1] as ShipTarget['what'], repository: m[2]!, sha: m[3]!.toLowerCase() } : undefined;
}

export const shipTarget = (t: ShipTarget): string => `${t.what}:${t.repository}@${t.sha}`;

/** A wait in the words people use: `the release of shop@1a2b3c4d`. */
export const shipWords = (t: ShipTarget): string => `the ${t.what} of ${t.repository.split('/').at(-1)}@${t.sha.slice(0, 8)}`;
