/**
 * The parts the admin console's pages share: a button that sends one admin
 * API call after the reader says yes to its question, and the column
 * tracks a settings table lays its rows on.
 */
import { useState, type CSSProperties } from 'react';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';

/** A settings table's column tracks. */
export const cols = (tracks: string): CSSProperties => ({ '--cols': tracks }) as CSSProperties;

/** Sends one admin API call, after the reader says yes to `confirm` when it has one, then reads the page again; a refusal shows in the toast. */
export function AdminAct({ label, method, url, body, tone, confirm }: { readonly label: string; readonly method: string; readonly url: string; readonly body?: unknown; readonly tone?: string; readonly confirm?: string }) {
  const { say, refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const go = (): void => {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    send(method, url, body)
      .then(refresh)
      .catch((e: unknown) => say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.'))
      .finally(() => setBusy(false));
  };
  return (
    <button className={`btn sm${tone ? ` ${tone}` : ''}`} type="button" disabled={busy} onClick={go}>
      {label}
    </button>
  );
}
