/**
 * A space that holds nothing yet (VAN-5017) opens on what it can hold, each
 * with its next move, instead of an empty Overview (room-page.ts).
 */

/** Whether a space holds nothing yet: no documents, no kind of work, no registry. */
export function spaceEmpty(documents: number, kinds: number, registries: number): boolean {
  return documents === 0 && kinds === 0 && registries === 0;
}
