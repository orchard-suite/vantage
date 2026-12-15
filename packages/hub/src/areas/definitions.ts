/**
 * What an area of each name holds (VAN-2040). The estate keeps one
 * definition for each area name: a line on what it is for, the kinds of
 * thing it holds, and what it does not hold. An agent reads it before it
 * sorts a thing, and a move into an area names one of its kinds. A thing
 * stays in its space unless it surely must be hidden.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { orgSetting } from '../org-settings.ts';

/** One kind of thing an area holds: a short word an agent names, and what it means. */
export interface AreaKind {
  readonly kind: string;
  readonly means: string;
}

export interface AreaDefinition {
  readonly name: string;
  /** What an area of this name is for, in a line. */
  readonly line: string;
  readonly holds: readonly AreaKind[];
  /** What it does not hold, each a line: what an agent might put there by mistake. */
  readonly not: readonly string[];
}

/** The definitions the hub starts with, until the estate sets its own. */
export const STARTING_DEFINITIONS: readonly AreaDefinition[] = [
  {
    name: 'Legal',
    line: 'Legal material only a few may read.',
    holds: [
      { kind: 'contract', means: 'a contract, or its terms' },
      { kind: 'pricing', means: 'negotiated prices and commercial terms' },
      { kind: 'advice', means: "legal advice, or counsel's work" },
      { kind: 'dispute', means: 'a claim, a dispute, or litigation' },
    ],
    not: ["a person's own planning, priorities, or notes", 'a summary of a vendor or a product that names no terms', 'anything that is only confidential in feel'],
  },
  {
    name: 'Security',
    line: 'What an attacker could use.',
    holds: [
      { kind: 'secret', means: 'a password, a key, a token, or another credential' },
      { kind: 'weakness', means: 'an open vulnerability or gap an attacker could use' },
      { kind: 'finding', means: "an audit's or a security review's findings" },
      { kind: 'incident', means: 'the details of a security incident' },
    ],
    not: ['status, plans, goals, or metrics about a system', 'a design or a runbook that holds no secret', 'a fixed weakness, once it is closed'],
  },
];

export const AreaKindSchema = z.object({ kind: z.string().trim().min(1).max(30), means: z.string().trim().min(1).max(200) }).strict();
export const AreaDefinitionSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    line: z.string().trim().min(1).max(200),
    holds: z.array(AreaKindSchema).min(1).max(12),
    not: z.array(z.string().trim().min(1).max(200)).max(12).default([]),
  })
  .strict();

/** A name the estate kept as a bare word: the starting definition of that name, else one that holds nothing until it is defined. */
function bare(name: string): AreaDefinition {
  return STARTING_DEFINITIONS.find((d) => d.name.toLowerCase() === name.toLowerCase()) ?? { name, line: '', holds: [], not: [] };
}

/** The org setting that holds the estate's definitions (once a list of names). */
export const DEFINITIONS_KEY = 'areaNames';

/** The estate's definitions: its own, else the hub's starting ones. */
export async function areaDefinitions(db: Db, orgId: string): Promise<readonly AreaDefinition[]> {
  const kept = await orgSetting(db, orgId, DEFINITIONS_KEY);
  if (!Array.isArray(kept) || !kept.length) return STARTING_DEFINITIONS;
  return kept.flatMap((k: unknown) => {
    if (typeof k === 'string') return [bare(k)];
    const d = AreaDefinitionSchema.safeParse(k);
    return d.success ? [d.data] : [];
  });
}

/** The definition of one area name, if the estate has it. */
export async function areaDefinition(db: Db, orgId: string, name: string): Promise<AreaDefinition | undefined> {
  return (await areaDefinitions(db, orgId)).find((d) => d.name.toLowerCase() === name.toLowerCase());
}

/** A definition as an agent reads it: what it is for, each kind it holds, and what it does not hold. */
export function definitionText(d: AreaDefinition): string {
  if (!d.holds.length) return `${d.name} has no definition yet, so it takes nothing in; a Platform admin defines it (vantage_workspaces action areaNames)`;
  const holds = d.holds.map((k) => `${k.kind} (${k.means})`).join(', ');
  return `${d.name}: ${d.line} It holds ${holds}.${d.not.length ? ` It does not hold ${d.not.join('; ')}.` : ''}`;
}
