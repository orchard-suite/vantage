/**
 * Where a secret a person types on a step card goes: a store outside the
 * hub's database, which holds it for a short time and lets one person
 * read it, as themselves. The hub writes a value in and can take it away;
 * it never reads one back, and it keeps no value anywhere of its own. A
 * new store is one file here that answers this interface.
 */

/** A secret to keep: its name in the store, the value, the one person who may read it, and when it ends. */
export interface DropInput {
  /** Letters, digits, and dashes: the store's own name for it. */
  readonly name: string;
  readonly value: string;
  /** The reader, as the store's sign-in provider names them. */
  readonly reader: string;
  readonly expires: Date;
}

/** What the store kept: where it is, how its reader reads it, and what names the reader's access, for taking it away. */
export interface Dropped {
  /** The address the reader reads it at. It names no value. */
  readonly ref: string;
  /** How the reader reads it, in a line an agent can follow. */
  readonly how: string;
  /** What the store needs to take the reader's access away, when it keeps access apart from the secret. */
  readonly access?: string | undefined;
}

export interface SecretDrop {
  readonly driver: string;
  /** Keeps a value for one reader until it expires. A store that could not give the reader access keeps nothing. */
  put(input: DropInput): Promise<Dropped>;
  /** Takes a secret and its reader's access away for good. False while the store still holds a part of it, so the caller comes back. */
  remove(name: string, access: string | undefined): Promise<boolean>;
}

/** A store in memory, for tests: what it holds, and who may read each. */
export function memoryDrop(): SecretDrop & { readonly held: Map<string, DropInput> } {
  const held = new Map<string, DropInput>();
  return {
    driver: 'memory',
    held,
    put: async (input) => {
      held.set(input.name, input);
      return { ref: `memory://drop/${input.name}`, how: `Read it as its reader from memory://drop/${input.name}.`, access: `access:${input.name}` };
    },
    remove: async (name) => {
      held.delete(name);
      return true;
    },
  };
}
