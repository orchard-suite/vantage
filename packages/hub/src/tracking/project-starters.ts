/** What a new project can start from: a task list, or a plan whose outcomes hold tasks and wait on what nobody knows yet. */
export const PROJECT_STARTERS = [
  { id: 'tasks', name: 'Blank', blurb: 'A task list: to do, doing, done, with due dates.' },
  { id: 'plan', name: 'A plan', blurb: 'Initiatives, the tasks under each, and what nobody knows yet.' },
] as const;
export type ProjectStarter = (typeof PROJECT_STARTERS)[number]['id'];
