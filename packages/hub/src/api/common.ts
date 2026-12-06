/** Helpers every API module uses: typed JSON bodies and the document lookup with a role check. */
import { workspaceForDocument } from '../bundles/door.ts';
import { shownDocumentById } from '../access/narrowing.ts';
import { documentFollowing } from '../identity/documents.ts';
import type { Context } from 'hono';
import { z, type ZodType } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import { requireWorkspace, requireWorkspaceById, type AccessibleWorkspace, type RoleCheck } from '../authz.ts';
import { type DocumentRow } from '../documents/repo.ts';
import { badRequest, notFound } from '../http.ts';
import type { Principal, Role } from '../auth/principal.ts';
import { requireUser } from '../authz.ts';

export async function body<T>(c: Context<HubEnv>, schema: ZodType<T>): Promise<T> {
  const raw = await c.req.json().catch(() => undefined);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw badRequest('invalid body', { issues: parsed.error.issues.map((i) => issueText(schema, i)) });
  return parsed.data;
}

/** One issue in words; a key the body's top level does not know names the keys it takes, so the caller mends it in one try. */
function issueText(schema: ZodType, i: z.core.$ZodIssue): string {
  if (i.code === 'unrecognized_keys' && !i.path.length && schema instanceof z.ZodObject) return `unknown key ${i.keys.join(', ')}; the body takes ${Object.keys(schema.shape).join(', ')}`;
  return `${i.path.join('.')}: ${i.message}`;
}

export function principal(c: Context<HubEnv>): Principal {
  return requireUser(c.get('principal'));
}

export interface DocumentScope {
  readonly p: Principal;
  readonly workspace: AccessibleWorkspace;
  readonly document: DocumentRow;
}

/** The document at /:workspace/:doc, with the caller holding at least `role` there. */
export async function scopedDocument(ctx: AppContext, c: Context<HubEnv>, role: Role): Promise<DocumentScope> {
  const p = principal(c);
  const here = await workspaceForDocument(ctx.db, p, c.req.param('workspace') ?? '', role);
  // An old address finds the document where it is now (VAN-3045).
  const { workspace, document } = await documentFollowing(ctx.db, p, here, c.req.param('doc') ?? '', role);
  return { p, workspace, document };
}

export const Id = z.string().min(1).max(200);
export const Name = z.string().min(1).max(200);
export const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'lower case letters, digits, and dashes').max(80);

export function who(p: Principal): string {
  return p.token ? `${p.userId} via token ${p.token.id}` : p.userId;
}

/** The document at /documents/:id, with the caller holding at least `role` in its workspace. */
export async function scopedDocumentById(ctx: AppContext, c: Context<HubEnv>, role: Role, o: RoleCheck = {}): Promise<DocumentScope> {
  const p = principal(c);
  const document = await shownDocumentById(ctx.db, p, c.req.param('id') ?? '');
  if (!document || document.org_id !== p.orgId) throw notFound('document');
  const workspace = await requireWorkspaceById(ctx.db, p, document.workspace_id, role, o);
  return { p, workspace, document };
}
