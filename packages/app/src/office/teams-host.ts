/**
 * The part of Teams' own script (its JavaScript library, which the tab's
 * page loads from Microsoft) that the tab uses, typed: starting up, and a
 * sign-in window of Teams' own.
 */

export interface TeamsApi {
  readonly app: { initialize(): Promise<void> };
  readonly authentication: { authenticate(o: { readonly url: string; readonly width: number; readonly height: number }): Promise<string> };
}

/** Teams' script, once its page has loaded it; none in a plain browser tab. */
export function teamsApi(): TeamsApi | undefined {
  return (globalThis as { microsoftTeams?: TeamsApi }).microsoftTeams;
}
