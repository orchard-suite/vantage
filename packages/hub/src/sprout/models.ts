/**
 * The models a person may pick for Sprout (VANR-319): the ones Claude Code
 * lists for the hub's credential, each with the levels it thinks at. Claude
 * Code is asked once and the answer kept a while, so opening the picker
 * starts nothing. A list that cannot be read keeps the last one, and says
 * why it could not, so the chat can say Claude is out of reach.
 */
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { query, type ModelInfo, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AppContext } from '../context.ts';
import { currentKey } from '../ai-key.ts';
import { EFFORTS, type Effort, type SproutModel, type SproutReach } from './contract.ts';
import { credentialEnv, processEnv } from './credential.ts';

/** Reads the models Claude Code offers now. */
export type ListModels = () => Promise<readonly SproutModel[]>;

/** How long one answer is kept: a new model shows within the hour. */
const KEEP_MS = 60 * 60_000;

/** Claude Code's row, as the picker shows it. */
export function sproutModelOf(m: ModelInfo): SproutModel {
  const efforts = m.supportsEffort ? (m.supportedEffortLevels ?? []).filter((e): e is Effort => (EFFORTS as readonly string[]).includes(e)) : [];
  return { value: m.value, name: modelName(m), description: m.description, efforts };
}

/** The model id a row runs as: a family, a version, and maybe a date and a context window, as in claude-haiku-4-5-20251001[1m]. */
const MODEL_ID = /^claude-([a-z]+)-(\d+(?:-\d+)*?)(?:-\d{8})?(?:\[[^\]]*\])?$/;

/** A model's name with its version, read from the id it runs as: Claude Code's own name, such as Opus, has none. Its pointer at the default model keeps Claude Code's name. */
export function modelName(m: Pick<ModelInfo, 'value' | 'displayName' | 'resolvedModel'>): string {
  const named = m.displayName || m.value;
  const id = m.value === 'default' ? null : MODEL_ID.exec(m.resolvedModel ?? '');
  if (!id?.[1] || !id[2]) return named;
  return `${id[1].charAt(0).toUpperCase()}${id[1].slice(1)} ${id[2].replaceAll('-', '.')}`;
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
    const q = query({ prompt: nothing(), options: { tools: [], settingSources: [], cwd, env: processEnv(home, credentialEnv(ctx.config, key), process.env, '5m') } });
    try {
      return (await q.supportedModels()).map(sproutModelOf);
    } finally {
      release();
      q.close();
    }
  };
}

/** The models kept, and whether Claude answered the last ask. */
export interface KeptModels {
  readonly models: readonly SproutModel[];
  readonly reach: SproutReach;
}

/** Reads the kept models; `fresh` asks Claude again now, as a person's Refresh does. */
export type ReadModels = (fresh?: boolean) => Promise<KeptModels>;

/** How much of Claude Code's words on a failure the chat shows. */
const MESSAGE_MAX = 300;

/** Keeps one answer for a while, and asks again at most once at a time. A failure is logged, keeps the last list, and says why. */
export function keptModels(ctx: AppContext, list: ListModels, now: () => number = Date.now): ReadModels {
  let kept: { readonly at: number; readonly models: readonly SproutModel[]; readonly reach: SproutReach } | undefined;
  let asking: Promise<KeptModels> | undefined;
  return async (fresh = false) => {
    if (!fresh && kept && kept.reach.state === 'ready' && now() - kept.at < KEEP_MS) return kept;
    asking ??= list()
      .then((models) => (kept = { at: now(), models, reach: { state: 'ready', checkedAt: new Date(now()).toISOString() } }))
      .catch((error: unknown) => {
        ctx.log.warn('sprout.models.failed', { error });
        const message = (error instanceof Error ? error.message : String(error)).slice(0, MESSAGE_MAX);
        return (kept = { at: now(), models: kept?.models ?? [], reach: { state: 'error', message, checkedAt: new Date(now()).toISOString() } });
      })
      .finally(() => (asking = undefined));
    return asking;
  };
}

const shared = new WeakMap<AppContext, ReadModels>();
/** The one kept list of a process, so the chat and the pages of Admin ask Claude once between them; the first to ask says how. */
export function readModels(ctx: AppContext, list?: ListModels): ReadModels {
  const kept = shared.get(ctx) ?? keptModels(ctx, list ?? claudeModels(ctx));
  shared.set(ctx, kept);
  return kept;
}
