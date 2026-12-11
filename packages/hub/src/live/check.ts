/**
 * Check as me (VAN-5051 point 6): whoever acts in the Jobs room opens their own live session,
 * as a conversation would, and reads whether the runtime holds a
 * template's tools for them, or why not. The hub never calls a product
 * itself, so the check ends where the hub's part ends: the session the
 * runtime opened, the tools it holds, and whether it holds the admin's
 * sign-in. The session ends as soon as it is read.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireRoom } from '../roles.ts';
import { endLive, openLive } from './session.ts';

export type ToolCheck = { readonly ok: true; readonly tools: readonly string[]; readonly signedIn: boolean } | { readonly ok: false; readonly why: string };

/** The template a gate tool came from: its id is `<template>.<tool>`. */
export const templateOf = (toolId: string): string => toolId.split('.')[0] ?? toolId;

export async function checkTool(ctx: AppContext, p: Principal, template: string): Promise<ToolCheck> {
  const admin = requireRoom(p, 'jobs', 'act');
  const live = await openLive(ctx, { orgId: admin.orgId, userId: admin.userId });
  if (!live) return { ok: false, why: 'The hub opened no session: it names no runtime gate, or nothing is on for you.' };
  if ('failed' in live) return { ok: false, why: live.failed };
  try {
    const skipped = live.open.skipped.find((s) => s.template === template);
    if (skipped) return { ok: false, why: skipped.why };
    const tools = live.open.tools.filter((t) => templateOf(t.id) === template).map((t) => t.id);
    if (!tools.length) return { ok: false, why: `The runtime holds no tool of ${template} for you.` };
    return { ok: true, tools, signedIn: live.open.grant };
  } finally {
    await endLive(ctx, admin.orgId, live.open.id);
  }
}
