/** A document's threads on the view it shows, in its Comments panel: those on the selected box first, those whose page is gone last. */
import { useMemo } from 'react';
import { here } from '../../lib/router.ts';
import { lit } from './lit.ts';
import { bare } from './model.ts';
import { documentOn, useShared, useShown, type SharedThread } from './shared.ts';
import { goneHere } from './shared-marks.tsx';
import { ThreadList } from './thread.tsx';

export function DocThreads({ file }: { readonly file: string }) {
  const on = useMemo(() => documentOn(file), [file]);
  const { threads, canEdit } = useShared(on);
  const { view, views, node } = useShown();
  const lost = (t: SharedThread): boolean => t.root.view !== null && views.length > 0 && !views.includes(t.root.view);
  const onNode = (t: SharedThread): number => Number(node !== undefined && t.root.targets.includes(node));
  const list = [...threads.filter((t) => t.root.view === view).sort((a, b) => onNode(b) - onNode(a)), ...threads.filter((t) => t.root.view === null || lost(t))];
  const page = bare(here());
  const show = (t: SharedThread): (() => void) | undefined => (t.root.anchor && !lost(t) ? () => lit.set({ key: t.root.id, page }) : undefined);
  return (
    <ThreadList
      on={on}
      threads={list}
      canEdit={canEdit}
      gone={(t) => lost(t) || goneHere(t, view)}
      onShow={show}
      onOver={(t) => {
        // A box lights while its thread is pointed at; a passage would pull the page to it, so that waits for a press.
        const a = t?.root.anchor;
        if (a && a.kind !== 'passage' && !lost(t)) lit.set({ key: t.root.id, page });
        else if (!t && threads.some((x) => x.root.id === lit.get()?.key && x.root.anchor?.kind !== 'passage')) lit.set(null);
      }}
      none="No open comments on this view."
    />
  );
}
