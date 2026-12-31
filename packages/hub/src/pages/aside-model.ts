/** Whether a document stands in its space's main list, as its own text says it (VAN-3046). Pure: a save reads it on a render thread. */

/** What a document's text says of where it belongs, as a save reads it. */
export interface AsideFacts {
  readonly archived: boolean;
  readonly agents: boolean;
  /** `space/document`, as written. */
  readonly replacedBy?: string;
}

export const asideOf = (d: { readonly archived?: boolean | undefined; readonly for?: string | undefined; readonly replaced_by?: string | undefined } | undefined): AsideFacts => ({
  archived: d?.archived === true || d?.replaced_by !== undefined,
  agents: d?.for === 'agents',
  ...(d?.replaced_by !== undefined ? { replacedBy: d.replaced_by } : {}),
});
