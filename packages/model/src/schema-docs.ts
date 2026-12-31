/**
 * What keeps a document's docs current: its contract (the pages it must
 * have, its readers, the checks every save enforces), the artifacts it
 * keeps and never draws, and the evidence that ties each box and each
 * section to the files it came from and the commit it was checked against.
 */
import { z } from 'zod';
import { SupportShape, supportProblem, type SupportLine } from './schema-support.ts';

/** What a document is about: a system (often a repository), a standard an estate follows, or a concept. */
export const DOC_KINDS = ['system', 'standard', 'concept'] as const;
export type DocKind = (typeof DOC_KINDS)[number];

/** Checks a contract can make every save enforce. */
export const DOCS_CHECKS = ['no-copied-facts', 'sections-name-boxes', 'name-every-box', 'evidence'] as const;
export type DocsCheck = (typeof DOCS_CHECKS)[number];

/** Where artifacts live in a document's folder; a file there is kept and never drawn. */
export const ARTIFACT_DIR = 'artifacts/';

/** `github.com/owner/name`: a host and a path, no scheme and no `.git`. */
export const REPOSITORY = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/[A-Za-z0-9_.-]+){2,}$/;

export const DocsSchema = z
  .object({
    kind: z.enum(DOC_KINDS).optional().describe('What the document is about: system, standard, or concept'),
    repository: z.string().regex(REPOSITORY, 'a repository is host/owner/name, such as github.com/acme/shop').optional().describe('The repository the document describes, as host/owner/name'),
    audience: z.string().optional().describe('Who the pages are written for'),
    pages: z.array(z.string().min(1)).optional().describe('Doc views the document must have; a missing one is an error every save refuses'),
    checks: z.array(z.enum(DOCS_CHECKS)).optional().describe('Page checks every save enforces as errors'),
    rules: z.array(z.string().min(1)).optional().describe('What the pages must do that no check can read, in words, for the writer'),
  })
  .strict();

export const ArtifactSchema = z
  .object({
    file: z.string().min(1).describe('Path of the file under artifacts/, relative to the document'),
    title: z.string().optional(),
    about: z.string().optional().describe('What it is and who writes it'),
  })
  .strict();

const TO = z.string().min(1).describe('A box id, a view id, or a page section as view#anchor');

/** The files of a repository a box, a view, or a section was read from, at a commit. */
export const CodeTieSchema = z
  .object({
    to: TO,
    files: z.array(z.string().min(1)).min(1).describe('Repository paths it came from: a file, or a folder ending in /'),
    commit: z.string().regex(/^[0-9a-f]{7,40}$/, 'a commit is 7 to 40 hex characters').describe('The commit the files were read at'),
  })
  .strict();

/** What a box, a view, or a section rests on: code at a commit, or any support line (VAN-3221). */
export const EvidenceSchema = z
  .object({ to: TO, files: CodeTieSchema.shape.files.optional(), commit: CodeTieSchema.shape.commit.optional(), ...SupportShape })
  .strict()
  .superRefine((e, ctx) => {
    const { to: _to, files, commit, ...line } = e;
    const code = files !== undefined || commit !== undefined;
    const lined = Object.values(line).some((v) => v !== undefined);
    if (code && lined) ctx.addIssue({ code: 'custom', message: 'an entry names the code it was read from (files and commit), or is a support line (kind, from, quote or says), never both: write two' });
    else if (code && (!files || !commit)) ctx.addIssue({ code: 'custom', message: 'a tie to code names its files and the commit they were read at' });
    else if (!code) {
      const wrong = lined ? supportProblem(line) : 'an entry names files and commit, or is a support line with a kind';
      if (wrong) ctx.addIssue({ code: 'custom', message: wrong });
    }
  });

export type DocsContract = z.output<typeof DocsSchema>;
export type Artifact = z.output<typeof ArtifactSchema>;
export type CodeTie = z.output<typeof CodeTieSchema>;
/** A tie to code, with its place in the document's `evidence`, which an edit of it names. */
export type EvidenceTie = CodeTie & { readonly at?: number };
export type Evidence = z.output<typeof EvidenceSchema>;
/** A support line of a box, a view, or a section, with its place in `evidence`. */
export interface EvidenceLine {
  readonly to: string;
  readonly at: number;
  readonly line: SupportLine;
}

/** The ties to code among a document's evidence, each with its place. */
export const codeTies = (evidence: readonly Evidence[] | undefined): EvidenceTie[] => (evidence ?? []).flatMap((e, at) => (e.files && e.commit ? [{ to: e.to, files: e.files, commit: e.commit, at }] : []));

/** The support lines among a document's evidence, each with its place. */
export const evidenceLines = (evidence: readonly Evidence[] | undefined): EvidenceLine[] =>
  (evidence ?? []).flatMap((e, at) => {
    const { to, files, commit: _commit, ...line } = e;
    return files ? [] : [{ to, at, line }];
  });
