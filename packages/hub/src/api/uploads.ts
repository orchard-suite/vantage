/**
 * The upload address a refusal of a path gives: a shell PUTs one file here
 * with no token, since the signed address is its own permission, and the
 * next write names it as `upload:<id>`.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { receiveUpload } from '../uploads.ts';

export function uploadRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'put', path: '/uploads/:token', summary: "Send one file to the upload address a refusal of a path gave (curl -T <file> <address>). The address is signed, takes one file, and lasts an hour; a write then names the file as upload:<id> in place of its bytes", tag: 'documents', params: ['token'], auth: 'none', responses: { '200': 'stored, with the line to send', '404': 'no such address', '409': 'the address already holds a file', '410': 'the address lapsed', '413': 'the file is over the limit' } });
  app.put('/uploads/:token', async (c) => {
    const r = await receiveUpload(ctx, c.req.param('token'), c.req.raw.body, Number(c.req.header('content-length') ?? '0'));
    return c.text(`stored ${r.bytes} bytes. In your write, send upload:${r.id} for this file.\n`);
  });
  return app;
}
