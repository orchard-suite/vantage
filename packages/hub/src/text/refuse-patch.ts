/** The addresses no patch changes, each refused with the way that does: what the hub builds from records and scopes, and a chat, whose words stand as they were said. */
import { badRequest } from '../http.ts';
import { POLICIES } from '../decisions/policy-text.ts';
import { refuseScopeWrite } from '../scopes/profile.ts';
import { refuseStandardWrite } from '../standards/write.ts';
import { thingAddress, type Address } from './address.ts';

/** Governance is worked out from the hub; it is never written. */
export function refuseGovernanceWrite(): never {
  throw badRequest(`governance is worked out from the hub and is never written: change who rules at ${POLICIES}, and who reads a space on its Members tab or in the scope tree (guide#ruling-policies)`);
}

export function refusePatch(a: Address): void {
  if (a.kind === 'standard') refuseStandardWrite(thingAddress(a));
  if (a.kind === 'scope') refuseScopeWrite(thingAddress(a));
  if (a.kind === 'governance') refuseGovernanceWrite();
  if (a.kind === 'sprout' && /^chats(\/|$)/.test(a.path)) throw badRequest('a chat is not edited: write to its address (vantage_write) to send it a message');
}
