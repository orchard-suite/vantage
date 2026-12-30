/** A state id from a status's name: lower case words joined by dashes, starting with a letter. A tracker's roles and groups match a team by the same. */
export function stateIdOf(name: string): string {
  const s = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return /^[a-z]/.test(s) ? s : `s-${s || 'status'}`;
}
