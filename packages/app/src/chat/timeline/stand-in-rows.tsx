/**
 * Plain stand-ins for what Sprout thought, did, and asked: one line each,
 * until the features that draw them are built.
 */
import { Spinner } from '../ui/spinner.tsx';
import type { TimelineRowOf } from './rows.ts';

const NOTE = 'flex items-center gap-2 px-1 text-muted text-s';

export function ReasoningRow({ row }: { readonly row: TimelineRowOf<'reasoning'> }) {
  return (
    <div className="whitespace-pre-wrap break-words px-1 text-muted text-s" data-row="thinking">
      {row.text}
    </div>
  );
}

export function WorkRow({ row }: { readonly row: TimelineRowOf<'work'> }) {
  const { name, ended } = row.entry;
  return (
    <div className={NOTE} data-row="tool">
      {ended ? null : <Spinner className="size-3" />}
      <span className="font-mono text-xs">{name}</span>
      <span>{ended ? (ended.error ? 'failed' : 'done') : 'running'}</span>
    </div>
  );
}

export function AskRow({ row }: { readonly row: TimelineRowOf<'ask'> }) {
  return (
    <div className={NOTE} data-row="ask">
      {row.entry.answer === undefined ? 'Sprout asked a question.' : 'Sprout asked a question, and it was answered.'}
    </div>
  );
}
