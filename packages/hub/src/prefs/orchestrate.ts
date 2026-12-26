/**
 * How Orchestrate groups the open work (VAN-5044 point 4, VAN-3180): by the
 * program it serves, by where it stands, or by when it lands. A person
 * keeps one for the map (`orchestrate.map`) and one for the List
 * (`orchestrate.list`).
 */
export const WORK_GROUPS = ['program', 'state', 'when'] as const;
export type WorkGroup = (typeof WORK_GROUPS)[number];

/** Each grouping's name on the switch. */
export const GROUP_WORD: Readonly<Record<WorkGroup, string>> = { program: 'Program', state: 'State', when: 'When' };
