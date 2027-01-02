/**
 * Which tools an agent always holds and which it asks for. The core is
 * listed on connect. Every other tool belongs to one group and is listed
 * and called through vantage_tool. Adding to the core changes a budget and
 * VAN-5004.
 */
export const CORE: readonly string[] = ['vantage_outline', 'vantage_find', 'vantage_read', 'vantage_patch', 'vantage_write', 'vantage_render', 'vantage_validate'];

/** What a laptop adds to the core: the working copy. */
export const LAPTOP_CORE: readonly string[] = ['vantage_checkout', 'vantage_sync'];

export const GROUPS: Readonly<Record<string, { readonly about: string; readonly tools: readonly string[] }>> = {
  documents: { about: 'version, strike, delete, move, space, layout, export, import, icon, style, template, deck, whiteboard', tools: ['vantage_history', 'vantage_strike', 'vantage_access', 'vantage_bundle', 'vantage_diff', 'vantage_styles', 'vantage_deck_from', 'vantage_board', 'vantage_delete', 'vantage_move', 'vantage_workspaces', 'vantage_explore', 'vantage_export', 'vantage_import', 'vantage_icons', 'vantage_workspace_icons'] },
  review: { about: 'comments, mentions, reactions, walkthroughs, an Orrery form in the chat', tools: ['vantage_comments', 'vantage_comment', 'vantage_resolve_comment', 'vantage_people', 'vantage_mentions', 'vantage_reactions', 'vantage_recordings', 'vantage_show_on_page', 'vantage_fill_form'] },
  records: { about: 'registries, supersede, move, fold, discard, imports, editions', tools: ['vantage_registries', 'vantage_decision_supersede', 'vantage_decision_move', 'vantage_decision_fold', 'vantage_decision_discard', 'vantage_decision_import', 'vantage_decision_next', 'vantage_standard_publish', 'vantage_exceptions_import'] },
  live: { about: 'connectors, drift, publishing, search index, jobs', tools: ['vantage_connectors', 'vantage_sources', 'vantage_connector_save', 'vantage_connector_run', 'vantage_drift', 'vantage_publications', 'vantage_publish', 'vantage_index', 'vantage_job_run'] },
  work: { about: 'tracked items: queue, claims, moves, questions, runs, tracker imports; leases, notes; proving space', tools: ['vantage_queue', 'vantage_item', 'vantage_lease', 'vantage_proving', 'vantage_work_import'] },
  journal: { about: "your journal and the pages beside it, in the journal plugin's own tools (VAN-5015); the hub's door lists them", tools: ['estate', 'read_journal', 'write_journal', 'list_pages', 'read_page', 'write_page'] },
};

/**
 * The tools that only read (VAN-5016). Each is listed with
 * `readOnlyHint: true`, so a client shows it without asking; every other
 * tool changes something and never says so. vantage_tool calls any tool,
 * so it is a write.
 */
export const READS: ReadonlySet<string> = new Set([
  'vantage_outline',
  'vantage_find',
  'vantage_read',
  'vantage_render',
  'vantage_validate',
  'vantage_explore',
  'vantage_export',
  'vantage_icons',
  'vantage_history',
  'vantage_diff',
  'vantage_comments',
  'vantage_people',
  'vantage_mentions',
  'vantage_recordings',
  'vantage_decision_next',
  'vantage_connectors',
  'vantage_sources',
  'vantage_drift',
  'vantage_publications',
  'vantage_queue',
  // The journal contract's read tools, served on the hub (VAN-5015).
  'estate',
  'read_journal',
  'list_pages',
  'read_page',
]);

export function groupOf(tool: string): string | undefined {
  return Object.entries(GROUPS).find(([, g]) => g.tools.includes(tool))?.[0];
}
