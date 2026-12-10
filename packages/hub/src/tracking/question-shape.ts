/**
 * What a question on an item carries beside its words (VAN-3142, VAN-3147):
 * a header, why it is asked now, and choices with a pick and its reason, or
 * `words` when the answer is a fact only the person holds.
 */
/** One choice a question offers (VAN-3142): its label, a line that says what it does and costs, and whether it is the asker's pick. */
export interface Choice {
  readonly label: string;
  readonly line: string;
  readonly pick?: true;
  /** Why the asker picks it, on a pick (VAN-3147). */
  readonly because?: string;
}

/** A question's shape beside its words (VAN-3142, VAN-3147): its header, why it is asked now, and its choices, or `words` for a fact only the person holds. */
export interface QuestionShape {
  readonly header?: string;
  readonly why?: string;
  readonly choices?: readonly Choice[];
  readonly multi?: true;
  readonly words?: true;
}

/** The shape's fields an event carries, with none it leaves out. */
export const shapeIn = (d: QuestionShape): QuestionShape => ({ ...(d.header ? { header: d.header } : {}), ...(d.why ? { why: d.why } : {}), ...(d.choices ? { choices: d.choices } : {}), ...(d.multi ? { multi: true as const } : {}), ...(d.words ? { words: true as const } : {}) });

/** A question in one line, for a list: what it asks, its choices, and the asker's pick with its reason. */
export function questionLine(q: QuestionShape & { readonly text: string; readonly options?: readonly string[] }): string {
  const asks = (q.text.split('\n').find((l) => l.trim()) ?? '').replace(/\*\*/g, '').trim();
  const labels = q.choices?.map((c) => c.label) ?? q.options ?? [];
  const pick = q.choices?.find((c) => c.pick);
  return `${asks}${labels.length ? ` (${labels.join(' / ')})` : ''}${pick ? `; the asker's pick: ${pick.label}${pick.because ? `, because: ${pick.because}` : ''}` : ''}`;
}
