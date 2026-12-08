// upstream: t3code apps/web/src/components/chat/useRestingComposerControlsLayout.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Which of the controls under the box fit: each block shows its label,
 * then its icon alone, then moves into the overflow menu, as the row
 * narrows. Measured again on every resize, every change inside the row,
 * and once the fonts load.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { observeResize } from '../lib/observe-resize.ts';
import { resolveRestingComposerControlsLayout } from './footer-layout.ts';
import { measureRestingComposerControls } from './resting-measurement.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';

export function useRestingComposerControlsLayout(host: HTMLDivElement | null, useControlsAsHost = false) {
  const [controls, setControls] = useState<HTMLDivElement | null>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const attachControls = (element: HTMLDivElement | null) => {
    controlsRef.current = element;
    setControls(element);
  };
  const [layout, setLayout] = useState<{ hiddenCount: number; iconOnlyCount?: number; visible: boolean }>({ hiddenCount: 0, visible: true });

  const measure = useStableCallback(() => {
    const currentHost = useControlsAsHost ? controls : host;
    if (currentHost === null || !controls) return;
    const measurement = measureRestingComposerControls(controls);
    const style = getComputedStyle(currentHost);
    const hostWidth = currentHost.clientWidth - (Number.parseFloat(style.paddingInlineStart) || 0) - (Number.parseFloat(style.paddingInlineEnd) || 0);
    setLayout((current) => {
      const next = resolveRestingComposerControlsLayout({ ...measurement, hostWidth, previous: current });
      return next.hiddenCount === current.hiddenCount && next.iconOnlyCount === current.iconOnlyCount && next.visible === current.visible ? current : next;
    });
  });

  useLayoutEffect(() => {
    const currentHost = useControlsAsHost ? controls : host;
    if (!currentHost || !controls) return;
    let stopObserving = () => {};
    const observeControls = () => {
      stopObserving();
      stopObserving = observeResize([currentHost, controls, ...controls.querySelectorAll<HTMLElement>('[data-resting-block], [data-composer-control-label], [data-chat-provider-model-picker-label]')], measure);
      measure();
    };
    observeControls();
    const mutations = new MutationObserver(observeControls);
    mutations.observe(controls, { childList: true, subtree: true, characterData: true });
    // The test browser has no font set.
    const fonts: FontFaceSet | undefined = document.fonts;
    fonts?.addEventListener('loadingdone', measure);
    return () => {
      stopObserving();
      mutations.disconnect();
      fonts?.removeEventListener('loadingdone', measure);
    };
  }, [host, controls, useControlsAsHost, measure]);

  return { controlsRef, attachControls, hiddenBlockCount: layout.hiddenCount, iconOnlyBlockCount: layout.iconOnlyCount ?? 0, controlsVisible: layout.visible };
}
