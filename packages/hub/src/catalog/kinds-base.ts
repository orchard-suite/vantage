/**
 * What every kind Vantage offers the catalog is made of (VAN-3021): its
 * fields and relations, the section and prefix they share, and the words
 * that say each is inventory.
 */
export type FieldType = 'string' | 'number' | 'boolean' | 'datetime' | 'enum' | 'url' | 'markdown' | 'user' | 'array';

export interface FieldDef {
  readonly type: FieldType;
  readonly title: string;
  readonly description?: string;
  readonly values?: readonly string[];
  /** How the catalog shows a number: as money. */
  readonly format?: { readonly kind: 'currency'; readonly currency: string };
}

/** The format of a number of US dollars. */
export const USD: NonNullable<FieldDef['format']> = { kind: 'currency', currency: 'USD' };

export interface RelationDef {
  readonly target: string;
  readonly many: boolean;
  readonly title: string;
  readonly inverseTitle: string;
}

export interface Blueprint {
  readonly id: string;
  readonly title: string;
  readonly group: string;
  readonly description: string;
  readonly fields: Readonly<Record<string, FieldDef>>;
  readonly relations: Readonly<Record<string, RelationDef>>;
}

/** The catalog section every Vantage kind is listed under. */
export const GROUP = 'Vantage';
/** The prefix of every kind Vantage offers. */
export const PREFIX = 'vantage_';

export const url: FieldDef = { type: 'url', title: 'Open in Vantage' };
export const scope: FieldDef = { type: 'string', title: 'Scope', description: "The scope of the organization's tree it serves, by its id." };
export const inventory = (what: string): string => `Inventory: ${what} Vantage holds it and pushes it on every change, overwriting what was here; change it in Vantage.`;
export const rel = (target: string, title: string, inverseTitle: string, many = false): RelationDef => ({ target: `${PREFIX}${target}`, many, title, inverseTitle });
