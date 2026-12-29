/**
 * The calls of a live card that ended (ORC-0085): each answer open with its
 * rows, one Excel file for every answer that kept its rows, and the calls
 * that failed or were stopped folded into one line that says what they
 * share. Each call's query and steps wait behind a fold.
 */
import { use, useId, useState } from 'react';
import { rowsPath, rowsSavePath } from '../../../../hub/src/sprout/paths.ts';
import { send } from '../../lib/api.ts';
import { openOutside } from '../../lib/router.ts';
import { toastManager } from '../ui/toast.tsx';
import { Dataset } from './tool-card-grid.tsx';
import { CallGlyph, Chev, Glyph, HowFold, ICON, ToolCardSharedCtx } from './tool-card-parts.tsx';
import { metaWords, sharedReason, TOOL_CARD_STATE_WORDS, type CallRows, type CallView } from './tool-card.ts';

const hasRows = (v: CallView): v is CallView & { readonly rows: CallRows } => v.rows !== undefined;

/** The line under a call's question: its rows and time, or why it ended. */
export function Meta({ v }: { readonly v: CallView }) {
  const m = metaWords(v);
  return (
    <span className="tc-mt">
      <span className="tc-sr">{TOOL_CARD_STATE_WORDS[v.state]}. </span>
      {m.lead ? (
        <>
          <span className={m.tone === 'bad' ? 'tc-bad' : m.tone === 'warn' ? 'tc-warn' : undefined}>{m.lead}</span>
          <span className="tc-sep">·</span>
        </>
      ) : null}
      {m.time}
    </span>
  );
}

/** What a call that ended came to: its rows, or why it ended, with its query and steps a tap away. */
export function Outcome({ v }: { readonly v: CallView }) {
  if (v.state === 'done' && hasRows(v)) return <Dataset v={v} inline />;
  const lead = v.state === 'done' ? (v.steps.at(-1)?.message ?? 'Done') : v.state === 'failed' ? v.error : `It got as far as: ${v.steps.at(-1)?.message ?? 'nothing yet'}`;
  return (
    <div className="tc-why">
      <div className={v.state === 'failed' ? 'tc-lead tc-bad' : 'tc-lead'}>{lead}</div>
      <HowFold v={v} />
    </div>
  );
}

/** One call that ended: its question and line, open to what it came to. */
function CallRow({ v, open: opens }: { readonly v: CallView; readonly open: boolean }) {
  const [open, setOpen] = useState(opens);
  const id = useId();
  return (
    <div className="tc-call">
      <button type="button" className="tc-cr" aria-expanded={open} aria-controls={id} onClick={() => setOpen((was) => !was)}>
        <CallGlyph v={v} />
        <span className="tc-q">{v.card.title ?? v.card.label}</span>
        <Chev />
        <Meta v={v} />
      </button>
      {open ? (
        <div className="tc-rb" id={id}>
          <Outcome v={v} />
        </div>
      ) : null}
    </div>
  );
}

/** Saves the Excel file of some calls' rows into the person's own files, and says where it went. */
export function useSaveRows(): { readonly save: (calls: readonly string[]) => Promise<void>; readonly saving: boolean } {
  const { conversationId } = use(ToolCardSharedCtx);
  const [saving, setSaving] = useState(false);
  const save = async (calls: readonly string[]): Promise<void> => {
    if (!conversationId) return;
    setSaving(true);
    try {
      const saved = await send<{ name: string; open?: string }>('POST', rowsSavePath(conversationId), { calls });
      toastManager.add({ type: 'success', title: 'Saved to your files', description: saved.name, ...(saved.open ? { actionProps: { children: 'Open', onClick: () => openOutside(saved.open!) } } : {}), data: { conversation: conversationId } });
    } catch (e) {
      toastManager.add({ type: 'error', title: 'The file was not saved', description: e instanceof Error ? e.message : String(e), data: { conversation: conversationId } });
    } finally {
      setSaving(false);
    }
  };
  return { save, saving };
}

/** One Excel file of every answer that kept its rows, a sheet each: to download, or to save into the person's own files. */
function Workbook({ answers }: { readonly answers: readonly CallView[] }) {
  const { conversationId } = use(ToolCardSharedCtx);
  const { save, saving } = useSaveRows();
  if (!conversationId) return null;
  const calls = answers.map((v) => v.entry.id);
  return (
    <div className="tc-wb">
      <span className="tc-wbt">
        <b>All {answers.length} answers</b> in one Excel file, a sheet each
      </span>
      <a className="tc-btn" href={rowsPath(conversationId, calls)} download data-full>
        {ICON.excel}Download
      </a>
      <button type="button" className="tc-btn" disabled={saving} onClick={() => void save(calls)}>
        {ICON.save}
        {saving ? 'Saving…' : 'Save to my files'}
      </button>
    </div>
  );
}

/** Calls that ended: the answers open with their rows; the misses wait in one line at the end. */
export function Ended({ calls }: { readonly calls: readonly CallView[] }) {
  const answers = calls.filter((v) => v.state === 'done');
  const missed = calls.filter((v) => v.state !== 'done');
  const kept = answers.filter((v) => v.rows?.whole);
  return (
    <>
      {answers.map((v) => (
        <CallRow key={v.entry.id} v={v} open />
      ))}
      {kept.length > 1 ? <Workbook answers={kept} /> : null}
      {missed.length ? <Missed missed={missed} /> : null}
    </>
  );
}

/** The calls that failed or were stopped, in one line that says what they share. */
function Missed({ missed }: { readonly missed: readonly CallView[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const failed = missed.every((v) => v.state === 'failed');
  const stopped = missed.every((v) => v.state === 'stopped');
  const why = sharedReason(missed);
  return (
    <div className="tc-grpw">
      <button type="button" className="tc-grp" aria-expanded={open} aria-controls={id} onClick={() => setOpen((was) => !was)}>
        <Glyph state={failed ? 'failed' : stopped ? 'stopped' : 'failed'} />
        <span>
          <b className={failed ? 'tc-bad' : 'tc-warn'}>
            {missed.length} {failed ? 'failed' : stopped ? 'stopped' : 'missed'}
          </b>
          {why ? (
            <>
              <span className="tc-sep">·</span>
              {why}
            </>
          ) : null}
        </span>
        <Chev />
      </button>
      {open ? (
        <div className="tc-nest" id={id}>
          {missed.map((v) => (
            <CallRow key={v.entry.id} v={v} open={false} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
