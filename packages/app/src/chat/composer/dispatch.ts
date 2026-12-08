// upstream: t3code composer.send@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * What a send does while Sprout answers. By default the message waits its
 * turn in the queue; the other way sends it now, which stops the answer
 * under way and makes this message the next one Sprout takes. Sprout has no
 * way to steer a turn that runs, so sending now takes steering's place.
 */

export type ComposerDispatchMode = 'auto' | 'queue' | 'now';
export type ActiveTurnComposerAction = Exclude<ComposerDispatchMode, 'auto'>;

export function resolveComposerDispatchMode(input: { readonly running: boolean; readonly alternateModifier: boolean; readonly activeTurnDefault?: ActiveTurnComposerAction }): ComposerDispatchMode {
  if (!input.running) return 'auto';
  const defaultAction = input.activeTurnDefault ?? 'queue';
  if (input.alternateModifier) return defaultAction === 'queue' ? 'now' : 'queue';
  return defaultAction;
}

export function alternateComposerDispatchAction(activeTurnDefault?: ActiveTurnComposerAction): ActiveTurnComposerAction {
  return resolveComposerDispatchMode({ running: true, alternateModifier: true, ...(activeTurnDefault === undefined ? {} : { activeTurnDefault }) }) as ActiveTurnComposerAction;
}

/** Whether the key that sends the other way is held: Command on a Mac, Control elsewhere. */
export function alternateModifierHeld(event: { readonly metaKey: boolean; readonly ctrlKey: boolean }, mac: boolean = isMac()): boolean {
  return mac ? event.metaKey : event.ctrlKey;
}

export function isMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}
