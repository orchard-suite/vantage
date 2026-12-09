/**
 * A space's front door at /request/<space>, or /request/<PREFIX> (VAN-3029,
 * VAN-3103): the space's members and the filers it names (VAN-2027) file
 * a request with a title and what they need. It is a put of the kind,
 * through the same verb every door calls; triage sets its scope, owner,
 * and size.
 */
export interface RequestModel {
  /** The kind a request is filed as. */
  readonly asks: { readonly address: string; readonly name: string };
  /** The space the request lands in. */
  readonly workspace: string;
  /** The scope that picks it up, by name, when the space serves one. */
  readonly scope: string | null;
}
