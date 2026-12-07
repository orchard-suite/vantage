/**
 * The models a person may pick for Sprout (VANR-319): the ones Claude Code
 * lists for the hub's credential, each with the levels it thinks at. Claude
 * Code is asked once and the answer kept a while, so opening the picker
 * starts nothing; a list that cannot be read answers empty, and the picker
 * then offers the model a conversation already has.
 */
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { query, type ModelInfo, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AppContext } from '../context.ts';
import { currentKey } from '../ai-key.ts';
import { EFFORTS, type Effort, type SproutModel } from './contract.ts';
import { credentialEnv, processEnv } from './credential.ts';

/** Reads the models Claude Code offers now. */
export type ListModels = () => Promise<readonly SproutModel[]>;

/** How long one answer is kept: a new model shows within the hour. */
const KEEP_MS = 60 * 60_000;

/** Claude Code's row, as the picker shows it. */
export function sproutModelOf(m: ModelInfo): SproutModel {
  const efforts = m.supportsEffort ? (m.supportedEffortLevels ?? []).filter((e): e is Effort => (EFFORTS as readonly string[]).includes(e)) : [];
  return { value: m.value, name: m.displayName || m.value, description: m.description, efforts };
}

/** Asks Claude Code with no message: it lists what the credential may use and calls no model. */
export function claudeModels(ctx: AppContext): ListModels {
  return async () => {
    const key = await currentKey(ctx.config);
    if (!key) return [];
    const home = join(tmpdir(), 'sprout', 'models');
    const cwd = join(tmpdir(), 'sprout-work');
    await Promise.all([mkdir(home, { recursive: true }), mkdir(cwd, { recursive: true })]);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    async function* nothing(): AsyncGenerator<SDKUserMessage> {
      await held;
    }
    const q = query({ prompt: nothing(), options: { tools: [], settingSources: [], cwd, env: processEnv(home, credentialEnv(ctx.config, key), process.env, ctx.config.SPROUT_WARM) } });
    try {
      return (await q.supportedModels()).map(sproutModelOf);
    } finally {
      release();
      q.close();
    }
  };
}

/** Keeps one answer for a while, and asks again at most once at a time. A failure is logged and answers empty, then asked again on the next read. */
export function keptModels(ctx: AppContext, list: ListModels, now: () => number = Date.now): ListModels {
  let kept: { readonly at: number; readonly models: readonly SproutModel[] } | undefined;
  let asking: Promise<readonly SproutModel[]> | undefined;
  return async () => {
    if (kept && now() - kept.at < KEEP_MS) return kept.models;
    asking ??= list()
      .then((models) => {
        kept = { at: now(), models };
        return models;
      })
      .catch((error: unknown) => {
        ctx.log.warn('sprout.models.failed', { error });
        return kept?.models ?? [];
      })
      .finally(() => (asking = undefined));
    return asking;
  };
}
