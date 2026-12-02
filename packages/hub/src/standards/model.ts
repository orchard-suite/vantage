/**
 * What an edition of a scope's standard holds (VAN-3018): its lines, the
 * packs that check them, the exceptions in force, and the procedure pages
 * that cite them. The body is what the hash covers; the manifest says
 * where it sits and what it was built on, and never moves the hash.
 */
import { z } from 'zod';
import type { Position } from '../decisions/types.ts';

/** The whole estate, as an address names it: `standard/estate`. Stored as the empty scope key. */
export const ESTATE = 'estate';

/** A scope's key in the editions table: its id, or '' for the whole estate. */
export type ScopeKey = string;

export const scopeName = (key: ScopeKey): string => (key === '' ? ESTATE : key);
export const scopeKey = (name: string): ScopeKey => (name === ESTATE ? '' : name);

/** Joins a workspace's owner and the program it serves in the key of the edition that binds it (VAN-3017). */
export const PAIR = '+';

/** The key of the edition that binds a workspace: its owner's, or its owner and program's. */
export const bindingKey = (owner: ScopeKey, program: string | null): ScopeKey => (program === null ? owner : `${scopeName(owner)}${PAIR}${program}`);

/** The owner and program a binding key joins, or none for a scope's own key. */
export function splitBinding(key: ScopeKey): { owner: ScopeKey; program: string } | undefined {
  const at = key.indexOf(PAIR);
  return at < 0 ? undefined : { owner: scopeKey(key.slice(0, at)), program: key.slice(at + 1) };
}

/** The same, as an address names it after standard/. */
export const bindingName = (owner: string | null, program: string | null): string => scopeName(bindingKey(owner ?? '', program));

/** One line of a standard: a record's position, where it came from, and how it reached this scope. */
export interface StandardLine {
  /** The record's id, which survives a move. */
  readonly record: string;
  /** Its citation when the edition was built. */
  readonly ref: string;
  readonly title: string;
  /** The record's category name: a scope's areas are its registries' categories. */
  readonly area: string;
  /** The workspace that holds the record. */
  readonly workspace: string;
  /** The scope the line belongs to and reaches from: its workspace's, or the scope that handed it its topic. */
  readonly from: ScopeKey;
  /** The topic it reaches by, when the scope it belongs to handed that topic to its workspace (VAN-3075); absent when it stays on its workspace's own scope. */
  readonly topic?: string;
  /** The scopes it came down through, nearest first, ending at `from`; empty for the scope's own line. */
  readonly path: readonly ScopeKey[];
  /** The facet that brought it in from elsewhere in the tree, when one did. */
  readonly facet?: string;
  readonly position: Position;
  /** The lines its record departs from, by record id; absent when none (VAN-3019). */
  readonly departs?: readonly string[];
  /** The open conflict that holds this line back here under the clash rule, by number; absent while it is in force. */
  readonly held?: number;
  /** The program it binds a workspace through, in an owner and program edition; absent when it came through the owner. */
  readonly program?: ScopeKey;
}

export const PACK_ORIGINS = ['starter', 'estate', 'source'] as const;

const PackId = z.string().trim().regex(/^[a-z0-9][a-z0-9._-]*$/, 'a pack id is lower case: letters, digits, dot, dash, underscore');

/** A pack the judge holds a body of, pinned by version and hash. */
const PinnedPackSchema = z
  .object({
    pack: PackId,
    version: z.string().trim().min(1).max(40),
    hash: z.string().trim().regex(/^sha256:[0-9a-f]{64}$/, 'a pack is pinned by sha256:<64 hex>'),
    origin: z.enum(['starter', 'estate']).describe("starter: a judge's built-in set the scope adopted; estate: the estate's own"),
    parameters: z.record(z.string(), z.unknown()).default({}),
    on: z.boolean().default(true),
  })
  .strict();

/** A pack a judge's source brings each pass, made from another engine's rules: no hash can pin it, so it is named with its source. */
const SourcePackSchema = z
  .object({
    pack: PackId,
    origin: z.literal('source').describe("source: a pack a judge's source brings each pass, such as a policy engine's rules"),
    source: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9._-]*$/, 'a source is named as the judge names it: lower case letters, digits, dot, dash, underscore')
      .describe("The name of the judge's source that brings it"),
    on: z.boolean().default(true),
  })
  .strict();

/** A pack a scope adopts, as its steward writes it in the estate's settings. */
export const PackSchema = z.discriminatedUnion('origin', [PinnedPackSchema, SourcePackSchema]);
export type Pack = z.output<typeof PackSchema>;

/** A pack an edition carries: the pin the judge installs by version and hash, or the source that brings it, and the scope that adopted it. */
export type PackPin = Pack & { readonly from: ScopeKey };

/** A pack as a change list names it: its version, or the source that brings it. */
export const packVersion = (p: Pack): string => (p.origin === 'source' ? `from source ${p.source}` : p.version);

/** A page that explains a line, carried by its address; its text stays its document's. */
export interface PagePin {
  /** workspace/document/file */
  readonly page: string;
  readonly title: string;
  /** The citations of the lines it cites. */
  readonly cites: readonly string[];
}

/** An exception in force (VAN-3020), as an edition carries it for a judge and the code that writes an engine's exemptions. */
export interface ExceptionPin {
  readonly exception: number;
  /** exception:<ULID>, the name another store gives what it writes from it. */
  readonly id: string;
  /** The citation of the record whose line it bends, and that record's id. */
  readonly line: string;
  readonly line_record: string;
  /** Where it stands, with every scope below. */
  readonly scope: string;
  /** The departing records it lets stand, by citation; none is any record there. */
  readonly records: readonly string[];
  readonly things: readonly string[];
  /** The rules it bends, as entries of its line's checked_by; absent bends every rule that checks the line, so an edition with none keeps its hash. */
  readonly rules?: readonly string[];
  /** The last day it is in force. */
  readonly ends: string;
  readonly granted_by: string;
  readonly safeguard: string;
}

/** An open conflict between two lines of an edition, and which one holds under the clash rule. */
export interface ConflictPin {
  readonly conflict: number;
  /** The two lines' citations. */
  readonly lines: readonly [string, string];
  /** The citation of the line that holds, or both while the ruling waits. */
  readonly holds: string;
}

/** A domain an edition's lines reach by (VAN-3092): the topic, the scope that handed it out, who holds it, and when a reader is in it. */
export interface DomainPin {
  readonly topic: string;
  /** The scope that handed it out, where its lines reach from. */
  readonly scope: ScopeKey;
  /** The scope that holds it, or the one workspace. */
  readonly owner?: string;
  readonly workspace?: string;
  readonly steward?: string;
  /** How a person reads the topic, such as AI. */
  readonly name?: string;
  /** When a reader is in the domain, in one sentence. */
  readonly applies?: string;
}

export const BOTH = 'both';

export interface EditionBody {
  readonly lines: readonly StandardLine[];
  readonly packs: readonly PackPin[];
  readonly exceptions: readonly ExceptionPin[];
  readonly pages: readonly PagePin[];
  /** Present only when a conflict is open, so an edition with none keeps its hash. */
  readonly conflicts?: readonly ConflictPin[];
  /** The domains its domain lines reach by, in topic order; present only when one does, so an edition with none keeps its hash (VAN-3092). */
  readonly domains?: readonly DomainPin[];
}

export const EMPTY_BODY: EditionBody = { lines: [], packs: [], exceptions: [], pages: [] };

export interface Manifest {
  readonly scope: string;
  readonly name: string;
  readonly kind: string;
  readonly steward?: string;
  /** The editions of the scopes it took lines from, as they stood when it was built. */
  readonly builds_on: readonly { readonly scope: string; readonly version: number }[];
}

export type Change =
  | { readonly what: 'line'; readonly change: 'added' | 'removed' | 'changed'; readonly ref: string; readonly line: string }
  | { readonly what: 'pack'; readonly change: 'added' | 'removed' | 'changed'; readonly pack: string; readonly version: string }
  | { readonly what: 'page'; readonly change: 'added' | 'removed'; readonly page: string };

export type EditionState = 'published' | 'pending' | 'refused';

export interface Edition {
  readonly scope: ScopeKey;
  readonly version: number;
  readonly state: EditionState;
  /** sha256:<hex> over the body. */
  readonly hash: string;
  readonly body: EditionBody;
  readonly manifest: Manifest;
  readonly changes: readonly Change[];
  readonly problems: readonly string[];
  readonly builtAt: Date;
  readonly publishedAt: Date | null;
  readonly publishedBy: string | null;
}
