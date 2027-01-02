/** What Sprout reads, with the person's next message, of each form in the chat that moved since it last heard: what it holds and still needs, or what came of it. It reaches nothing past the database, as offer-told.ts does not. */
import type { Db } from '../db/db.ts';
import type { FormFill, FormStand } from './form-shape.ts';

const shown = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 300);

function said(stand: FormStand): string {
  if (stand.kind === 'discarded') return 'the person discarded it. Nothing was sent. Do not open it again unless they ask.';
  if (stand.kind === 'scheduled') return `the person set it to run later: ${stand.href}`;
  return `the person submitted it, as run ${stand.run}. When the chat last saw it: ${stand.word}. Anything it gave back shows to them alone.`;
}

export async function untoldForms(db: Db, conversationId: string): Promise<string | undefined> {
  const rows = await db.query<{ action: string; title: string; fill: FormFill; missing: string[]; wrong: string[]; stand: FormStand | null; moved_at: Date }>(
    'update sprout_forms set told = true where conversation_id = $1 and not told returning action, title, fill, missing, wrong, stand, moved_at',
    [conversationId],
  );
  if (!rows.length) return undefined;
  const lines = rows
    .sort((a, b) => a.moved_at.getTime() - b.moved_at.getTime())
    .map((r) => {
      if (r.stand) return `- ${r.title} (${r.action}): ${said(r.stand)}`;
      const held = Object.entries(r.fill.inputs).flatMap(([k, v]) => (v === null || v === '' ? [] : [`${k}: ${shown(v)}`]));
      return `- ${r.title} (${r.action}) is still open. It holds ${[...(r.fill.entity ? [`on: ${r.fill.entity}`] : []), ...held].join('; ') || 'nothing yet'}. ${r.missing.length ? `Still needed: ${r.missing.join(', ')}.` : 'Nothing is missing: it waits for their Submit.'}${r.wrong.length ? ` Wrong: ${r.wrong.join('; ')}.` : ''}`;
    });
  return `[Since your last turn, of the forms in this chat:\n${lines.join('\n')}]`;
}
