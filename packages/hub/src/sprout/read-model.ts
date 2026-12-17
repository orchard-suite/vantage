/** The model a call on Claude Code's credential reads with: the hub's, where it is Claude's; else Claude Code's default. */
export const readModel = (model: string | undefined): string => (model && /^claude/i.test(model) ? model : 'sonnet');
