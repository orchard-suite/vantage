/** The first line of a commit that brings others in, or that a release tool writes: it is no work of its own. Postgres reads the same pattern. */
export const NO_WORK = /^(Merge |chore(\([^)]*\))?: release )/;
