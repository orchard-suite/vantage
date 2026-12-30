/** How an item says it is a tracker's version (VAN-3175 point 1): its ref is the version's id in the tracker, marked so no ticket's key is ever one. */
export const VERSION_REF = 'version:';

export const versionRef = (id: string): string => `${VERSION_REF}${id}`;

/** Whether an item is a tracker's version, by its ref. */
export const isVersionRef = (ref: string | null): boolean => ref !== null && ref.startsWith(VERSION_REF);
