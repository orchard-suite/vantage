/** A run's cost as a run record holds it. */
export interface RunCost {
  readonly amount: number;
  readonly currency: string;
  readonly tokens?: number;
}

/** What the meter says of a run: its cost, and the seconds it worked since the time asked, when it says. */
export interface Metered {
  readonly cost: RunCost;
  readonly seconds?: number;
}

/** Asks what one run cost and how long it worked since `since`; undefined when it cannot say. */
export type CostOf = (run: string, since?: string) => Promise<Metered | undefined>;

/** An item action as far as the meter reads it. */
export interface MeteredAction {
  readonly item?: string | undefined;
  readonly claim?: unknown;
  readonly finish?: { readonly seconds?: number | undefined; readonly cost?: unknown } | undefined;
}

export const COST_TIMEOUT_MS: number;
export function parseCost(out: string): Metered | undefined;
export function costCommand(command: string | undefined, log: (line: string) => void, timeoutMs?: number): CostOf | undefined;
export function priceActions<A extends MeteredAction>(actions: readonly A[], claims: Map<string, string>, costOf: CostOf | undefined, run: string, now: string): Promise<A[]>;
export function itemCall(tool: string, input: unknown): { readonly actions: readonly MeteredAction[]; with(actions: readonly MeteredAction[]): unknown } | undefined;
export function hook(hookInput: string, claimsFile: string, run: string, command: string | undefined, log: (line: string) => void, now?: string): Promise<string>;
