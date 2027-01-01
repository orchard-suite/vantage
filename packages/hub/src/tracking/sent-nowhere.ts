/** What an agent is told when its words send a person somewhere in Vantage and say nowhere. */
import { badRequest } from '../http.ts';
import { HELP_PLACES, sentNowhere } from '../web/places.ts';

/** Words that send a person somewhere in Vantage link the place (VAN-0005): nobody has to know where it is. */
export function refuseSentNowhere(q: string): void {
  const line = sentNowhere(q);
  if (line) throw badRequest(`"${line}" sends a person somewhere in Vantage and gives no link, and they may not know where it is. Link the place, as [your mail card](https://...): vantage_read ${HELP_PLACES} lists every one with its link, and a thing such as an item or a page has its link in the answer that named it (guide#writing-for-a-person)`);
}
