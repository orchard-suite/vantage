// upstream: t3code model.picker@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The models a person may pick, read from the hub once per page and shared
 * by every picker on it. A read that fails is tried again by the next
 * picker that opens, and Refresh asks the hub to ask Claude again now.
 */
import { useCallback, useEffect, useState } from 'react';
import { SPROUT_MODELS_API, type SproutModel, type SproutModels } from '../../../../hub/src/sprout/contract.ts';
import { get } from '../../lib/api.ts';

/** Reads the list; `fresh` asks Claude again now. */
export type ReadModels = (fresh?: boolean) => Promise<SproutModels>;

let reading: Promise<SproutModels> | undefined;

const fetchModels = (fresh: boolean): Promise<SproutModels> => get<SproutModels>(fresh ? `${SPROUT_MODELS_API}?fresh=1` : SPROUT_MODELS_API);

/** Reads the list, or the one read already under way; a fresh read replaces it for every picker after. */
export const readModels: ReadModels = (fresh = false) => {
  if (fresh || !reading) {
    const read = fetchModels(fresh).catch((error: unknown) => {
      if (reading === read) reading = undefined;
      throw error;
    });
    reading = read;
  }
  return reading;
};

/** Forgets the list, so the next read asks the hub again. */
export function forgetModels(): void {
  reading = undefined;
}

export interface SproutModelsState {
  /** The list, once read; undefined until then and when the hub did not answer. */
  readonly models: SproutModels | undefined;
  readonly refreshing: boolean;
  readonly refresh: () => void;
}

export function useSproutModels(read: ReadModels = readModels): SproutModelsState {
  const [models, setModels] = useState<SproutModels>();
  const [refreshing, setRefreshing] = useState(false);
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
  const refresh = useCallback(() => {
    setRefreshing(true);
    read(true).then(
      (m) => {
        setModels(m);
        setRefreshing(false);
      },
      () => setRefreshing(false),
    );
  }, [read]);
  return { models, refreshing, refresh };
}

/** The model a conversation answers with: the one it picked, else the hub's default. */
export function modelOf(list: SproutModels | undefined, picked: string): SproutModel | undefined {
  const value = picked || list?.default || '';
  return list?.models.find((m) => m.value === value || m.name === value);
}
