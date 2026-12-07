// upstream: t3code model.picker@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The models a person may pick, read from the hub once per page and shared
 * by every picker on it. A read that fails is tried again by the next
 * picker that opens.
 */
import { useEffect, useState } from 'react';
import { SPROUT_MODELS_API, type SproutModel, type SproutModels } from '../../../../hub/src/sprout/contract.ts';
import { get } from '../../lib/api.ts';

let reading: Promise<SproutModels> | undefined;

/** Reads the list, or the one read already under way. */
export function readModels(fetchModels: () => Promise<SproutModels> = () => get<SproutModels>(SPROUT_MODELS_API)): Promise<SproutModels> {
  reading ??= fetchModels().catch((error: unknown) => {
    reading = undefined;
    throw error;
  });
  return reading;
}

/** Forgets the list, so the next read asks the hub again. */
export function forgetModels(): void {
  reading = undefined;
}

/** The list, once read; undefined until then and when the hub did not answer. */
export function useSproutModels(read: () => Promise<SproutModels> = readModels): SproutModels | undefined {
  const [models, setModels] = useState<SproutModels>();
  useEffect(() => {
    let live = true;
    read().then(
      (m) => live && setModels(m),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [read]);
  return models;
}

/** The model a conversation answers with: the one it picked, else the hub's default. */
export function modelOf(list: SproutModels | undefined, picked: string): SproutModel | undefined {
  const value = picked || list?.default || '';
  return list?.models.find((m) => m.value === value || m.name === value);
}
