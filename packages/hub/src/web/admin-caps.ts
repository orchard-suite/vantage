/**
 * What a role may do in a workspace, in the order the admin console's
 * grid lists it; the hub's pages and the app share it, so it imports
 * nothing.
 */
export const CAPS = ['Open and comment', 'Edit diagrams', 'Start builders', 'Share and make guest links', 'Connectors and publications', 'Delete diagrams', 'Set who deletes'] as const;

/** One ability: yes, no, or only for what they made. */
export type Can = 'yes' | 'no' | 'own';
