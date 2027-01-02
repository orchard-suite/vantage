/**
 * What the runtime takes from, and gives, the hub for a conversation on
 * the shared host as it runs (ORC-0063 point 11): the files its person
 * sent with a message, which it puts in the sandbox's work folder; the
 * pictures the agent's tools handed it, which the chat shows, kept here
 * before the event that names them; and Sprout's own tools, which the
 * sandbox's agent calls through the runtime's gate and the hub serves as
 * the conversation's person. Only the runtime's own agent or a Platform
 * admin takes or gives any: a file is the person's own.
 */
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { HostFile } from '@vantage/host/contract';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { conflict, forbidden, HttpError, notFound } from '../http.ts';
import { isRunner } from '../jobs/runner.ts';
import { overrides } from '../roles.ts';
import { keepAttachment, readAttachment } from './attachments.ts';
import { ATTACHMENT_MAX_BYTES, attachmentKind } from './contract.ts';
import { sharedFilePath } from './hosted-words.ts';
import { SHARED_HOST } from './hosts.ts';
import { sproutPrincipal } from './principal.ts';
import { formDoor } from './form-tool.ts';
import { workDoor } from './offer-tools.ts';
import { sproutServer } from './tool-asks.ts';
import { servedBy } from '../proving/org.ts';

/** A conversation on the shared host, for the runtime or an admin; `personal` asks for a person's own, not a job's. */
async function onShared(ctx: AppContext, p: Principal, id: string, personal: boolean): Promise<{ readonly user_id: string }> {
  if (!overrides(p) && !(await isRunner(ctx, p))) throw forbidden("only the runtime's own agent or a Platform admin takes or gives a conversation's files or tools");
  const r = await maybe<{ user_id: string; host: string | null; job_run: string | null }>(ctx.db, `select user_id, host, job_run from sprout_conversations where ${servedBy('org_id', '$1')} and id = $2`, [p.orgId, id]);
  if (!r) throw notFound(`conversation ${id}`);
  if (r.host !== SHARED_HOST) throw conflict('a conversation no longer on the shared host takes no files or tools');
  if (personal && r.job_run !== null) throw conflict("a job's conversation takes no files or tools of a person's");
  return r;
}

/** One file its person sent, with the type it is served as. */
export async function sharedAttachment(ctx: AppContext, p: Principal, id: string, file: string): Promise<{ readonly bytes: Uint8Array; readonly type: string }> {
  await onShared(ctx, p, id, true);
  const a = await readAttachment(ctx.blob, id, file);
  if (!a) throw notFound(`file ${file}`);
  return a;
}

/** Keeps a picture a tool handed the conversation's agent, and answers it as the event names it: by its path here. Only a picture is kept. */
export async function keepShownPicture(ctx: AppContext, p: Principal, id: string, type: string, bytes: Uint8Array): Promise<HostFile> {
  await onShared(ctx, p, id, false);
  const name = `picture.${type.split('/')[1] ?? 'png'}`;
  if (attachmentKind(name, type) !== 'image') throw new HttpError(415, 'the chat shows a picture a tool handed its agent: PNG, JPEG, GIF, or WebP');
  if (bytes.length > ATTACHMENT_MAX_BYTES.image) throw new HttpError(413, `a picture is at most ${ATTACHMENT_MAX_BYTES.image / 1024 / 1024} MB`);
  const a = await keepAttachment(ctx.blob, id, name, type, bytes);
  return { name: a.name, type: a.mimeType, size: a.size, path: sharedFilePath(id, a.id) };
}

/** Answers one MCP request of the conversation's Sprout tools, served as its person: a Platform admin's holds the secret ask. Stateless, as the hub's own door is. */
export async function sharedMcp(ctx: AppContext, p: Principal, id: string, req: Request): Promise<Response> {
  const r = await onShared(ctx, p, id, true);
  const person = await sproutPrincipal(ctx.db, r.user_id, id);
  if (!person) throw notFound(`the person of conversation ${id}`);
  const server = sproutServer(overrides(person), await workDoor(ctx, person, id), formDoor(ctx, person, id));
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  try {
    const body: unknown = await req.clone().json().catch(() => undefined);
    return await transport.handleRequest(req, body === undefined ? undefined : { parsedBody: body });
  } finally {
    await server.close().catch(() => undefined);
  }
}
