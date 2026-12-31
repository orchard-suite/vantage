/** A record's threads at the foot of its page (VAN-3022, VAN-3048), and a box for one on the record as a whole. */
import { useMemo, useState } from 'react';
import { Button } from '../../chat/ui/button.tsx';
import { here } from '../../lib/router.ts';
import { lit } from './lit.ts';
import { MentionBox, NOTHING_WRITTEN, written } from './mention-box.tsx';
import { bare } from './model.ts';
import { goneHere } from './shared-marks.tsx';
import { recordOn, useShared, useSharedActs } from './shared.ts';
import { ThreadList } from './thread.tsx';

export function RecordThreads({ refOf }: { readonly refOf: string }) {
  const on = useMemo(() => recordOn(refOf), [refOf]);
  const { threads, canEdit } = useShared(on);
  const acts = useSharedActs(on);
  const [said, setSaid] = useState(NOTHING_WRITTEN);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const page = bare(here());
  const post = async (): Promise<void> => {
    if (busy || !said.text.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      await acts.post({ text: written(said) });
      setSaid(NOTHING_WRITTEN);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The comment did not post.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h2 id="comments">Comments</h2>
      <ThreadList on={on} threads={threads} canEdit={canEdit} gone={(t) => goneHere(t, undefined)} onShow={(t) => (t.root.anchor ? () => lit.set({ key: t.root.id, page }) : undefined)} none="No open comments. Select words in the record to comment on them." />
      <div className="mt-3">
        <MentionBox on={on} value={said} onChange={setSaid} onEnter={() => void post()} label="Comment" placeholder="Comment on the whole record. @ asks Sprout or a person." />
        <div className="mt-1.5 flex items-center justify-end gap-2">
          {problem ? (
            <span role="status" className="flex-1 text-xs text-bad-ink">
              {problem}
            </span>
          ) : null}
          <Button size="xs" variant="outline" disabled={busy || !said.text.trim()} onClick={() => void post()}>
            Comment
          </Button>
        </div>
      </div>
    </>
  );
}
