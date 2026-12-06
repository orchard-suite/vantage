// upstream: t3code apps/web/src/components/chat/draftHeroTransition.test.ts@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { runMobileComposerTransition } from './new-chat-transition.ts';

type StartViewTransition = (update: () => void | Promise<void>) => {
  finished: Promise<void>;
};

const GLOBALS = ['window', 'document'] as const;
const before = new Map<string, PropertyDescriptor | undefined>();

/** Puts a stand-in in place of a global until the test ends. */
function stubGlobal(name: (typeof GLOBALS)[number], value: unknown): void {
  if (!before.has(name)) before.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function stubEnvironment(input: { mobile: boolean; reducedMotion?: boolean; startViewTransition?: StartViewTransition }) {
  const styles = new Map<string, string>();
  const root = {
    style: {
      setProperty: (name: string, value: string) => styles.set(name, value),
      removeProperty: (name: string) => styles.delete(name),
      getPropertyValue: (name: string) => styles.get(name) ?? '',
    },
    dataset: {} as Record<string, string>,
  };
  stubGlobal('window', {
    matchMedia: (query: string) => ({
      matches: query.includes('max-width') ? input.mobile : (input.reducedMotion ?? false),
    }),
  });
  stubGlobal('document', {
    documentElement: root,
    ...(input.startViewTransition ? { startViewTransition: input.startViewTransition } : {}),
  });
  return root;
}

/** A view transition that runs its update after the old snapshot, like the browser does. */
function deferredViewTransition(): StartViewTransition {
  return (update) => ({
    finished: Promise.resolve().then(update),
  });
}

describe('runMobileComposerTransition', () => {
  afterEach(() => {
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
    before.clear();
  });

  test.each([
    { name: 'desktop viewport', mobile: false, active: true },
    { name: 'reduced motion', mobile: true, reducedMotion: true, active: true },
    { name: 'panel motion off', mobile: true, active: false },
    { name: 'no view transition support', mobile: true, active: true, unsupported: true },
  ])('applies the update before returning on $name', ({ unsupported, active, name: _name, ...env }) => {
    const startViewTransition = mock(deferredViewTransition());
    stubEnvironment({ ...env, ...(unsupported ? {} : { startViewTransition }) });
    const update = mock(() => undefined);

    const docking = runMobileComposerTransition(update, { active, durationMs: 200 });

    expect(docking).toBeUndefined();
    expect(update).toHaveBeenCalledTimes(1);
    expect(startViewTransition).not.toHaveBeenCalled();
  });

  test('applies the update once inside a mobile view transition and resolves after it', async () => {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const startViewTransition = mock((update: () => void | Promise<void>) => {
      void Promise.resolve().then(update);
      return { finished };
    });
    const root = stubEnvironment({ mobile: true, startViewTransition });
    const update = mock(() => undefined);

    const docking = runMobileComposerTransition(update, { active: true, durationMs: 200 });

    expect(update).not.toHaveBeenCalled();
    expect(root.dataset.mobileComposerRouteTransition).toBe('true');
    expect(root.style.getPropertyValue('--mobile-composer-transition-duration')).toBe('200ms');
    await docking;
    expect(update).toHaveBeenCalledTimes(1);
    expect(root.dataset.mobileComposerRouteTransition).toBe('true');
    finish();
    await finished;
    await Promise.resolve();
    expect(root.dataset.mobileComposerRouteTransition).toBeUndefined();
    expect(root.style.getPropertyValue('--mobile-composer-transition-duration')).toBe('');
    expect(update).toHaveBeenCalledTimes(1);
  });

  test.each([
    {
      name: 'the transition cannot start',
      startViewTransition: (): ReturnType<StartViewTransition> => {
        throw new Error('InvalidStateError');
      },
      update: mock(() => undefined),
    },
    {
      name: 'the update throws',
      startViewTransition: deferredViewTransition(),
      update: mock(() => {
        throw new Error('render failed');
      }),
    },
    {
      name: 'an inline update throws',
      mobile: false,
      startViewTransition: deferredViewTransition(),
      update: mock(() => {
        throw new Error('render failed');
      }),
    },
  ])('still releases the caller once when $name', async ({ mobile = true, startViewTransition, update }) => {
    stubEnvironment({ mobile, startViewTransition });

    await runMobileComposerTransition(update, { active: true, durationMs: 200 });

    expect(update).toHaveBeenCalledTimes(1);
  });
});
