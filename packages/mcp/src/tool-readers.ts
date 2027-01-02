/**
 * How what each write tool is sent reaches a person (VAN-0014 point 5).
 * A tool that changes something and is not named here fails
 * client-schema.test.ts, so a new way to write to a person cannot ship
 * before someone decides who reads its words first.
 *
 * - `door`: words a person is shown as they were sent. The hub's reader
 *   reads them first; `vantage_item` says so field by field, in
 *   item-readers.ts.
 * - `work`: a document, a page, a record, or a day of the journal, which
 *   its author writes whole and a person opens to read. Its title, a
 *   question it asks a person, and an item's own text go through the door.
 * - `none`: names, places, settings, and files, and no words of its own.
 */
export type ToolReader = 'door' | 'work' | 'none';

export const TOOL_READERS: Readonly<Record<string, ToolReader>> = {
  vantage_access: 'none',
  vantage_board: 'work',
  vantage_bundle: 'none',
  vantage_comment: 'door',
  vantage_connector_run: 'none',
  vantage_connector_save: 'none',
  vantage_decision_discard: 'none',
  vantage_decision_fold: 'work',
  vantage_decision_import: 'work',
  vantage_decision_move: 'work',
  vantage_decision_supersede: 'work',
  vantage_deck_from: 'work',
  vantage_delete: 'none',
  vantage_exceptions_import: 'work',
  vantage_fill_form: 'door',
  vantage_index: 'none',
  vantage_item: 'door',
  vantage_job_run: 'none',
  vantage_lease: 'none',
  vantage_move: 'none',
  vantage_patch: 'work',
  vantage_proving: 'none',
  vantage_publish: 'none',
  vantage_reactions: 'none',
  vantage_registries: 'none',
  vantage_resolve_comment: 'door',
  vantage_show_on_page: 'door',
  vantage_standard_publish: 'work',
  vantage_strike: 'none',
  vantage_styles: 'work',
  vantage_tool: 'none',
  vantage_work_import: 'none',
  vantage_workspace_icons: 'none',
  vantage_workspaces: 'none',
  vantage_write: 'work',
  write_journal: 'work',
  write_page: 'work',
};
