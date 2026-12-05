/**
 * The preview hub's conflicts between records (preview-hub.ts calls it), one
 * of every kind the conflict page draws: a pair the agent thinks may not
 * clash, an amendment into a record's list, a merge into a new record, a fix
 * Ada declined, and one she settled. Every write goes through the hub's API
 * as Ada's.
 */
type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const BASE = { category: 3, decidedOn: '2026-11-20', context: 'Why it was needed.', consequences: 'What follows.' };

export async function seedConflicts(call: Call, ada: { headers: Headers; email: string }): Promise<void> {
  const record = async (extra: Record<string, unknown>): Promise<string> => ((await call(ada.headers, 'POST', '/registries/BEA/decisions', { ...BASE, deciders: [ada.email], ...extra })) as { decision: { ref: string } }).decision.ref;
  const file = async (head: Record<string, unknown>, why: string, evidence: string, pick: string, against: string): Promise<void> => {
    await call(ada.headers, 'POST', '/text/write', { writes: [{ address: 'conflicts', text: `---\n${JSON.stringify(head)}\n---\n\n## Why\n\n${why}\n\n## Evidence\n\n${evidence}\n\n## Pick\n\n${pick}\n\n## Against\n\n${against}\n` }] });
  };

  // 1: the agent leans to not a conflict.
  const feed = await record({ title: 'Only the change feed leaves the hub', decision: 'Nothing leaves the hub but the change feed.' });
  const broker = await record({ title: 'Item events go to the broker', decision: 'Every item event goes onto the broker through an outbox.' });
  await file({ records: [feed, broker], passages: [{ record: feed, quote: 'Nothing leaves the hub but the change feed.' }, { record: broker, quote: 'Every item event goes onto the broker' }], pick: { way: 'none', confidence: 'leaning' } }, 'One says only the feed leaves; the other sends events out.', 'The code sends events to the broker today.', 'The newer record is what the code does.', 'The feed alone is simpler to secure.');

  // 2: an amendment inside a list, with a long title on the side that changes.
  const inbox = await record({
    title: "The Inbox shows the approvals that wait on the reader in the estate's approvals inbox, and decides them through their own actions",
    decidedOn: '2026-11-18',
    decision: "- **The Inbox shows the approvals inbox.** A row for each pending approval that names the reader among its approvers.\n- **Read live, stored nowhere.** Beacon asks the catalog on each page, as a product reading for the reader. It keeps no copy. When the catalog does not answer in time, the group says so in one line.\n- **Decide through the record's own actions.** Picking a row opens the record in the pane, with the actions the catalog opens to the reader.\n- **Agents read, people decide.** An agent sees the same rows. It never runs their actions.",
  });
  const events = await record({ title: 'The broker carries what happened between members, and nothing inside one', decidedOn: '2026-11-22', decision: '1. **Inside a member, nothing rides the broker.**\n2. **A member never asks another member on every page for what an event could tell it.** It takes the event that says the state moved, reads the source again, and keeps what it shows.' });
  await file(
    { records: [inbox, events], passages: [{ record: inbox, quote: 'Beacon asks the catalog on each page, as a product reading for the reader. It keeps no copy.' }, { record: events, quote: 'A member never asks another member on every page for what an event could tell it.' }], pick: { way: 'amend', keep: events, amend: inbox, old: 'Beacon asks the catalog on each page, as a product reading for the reader. It keeps no copy.', new: `Beacon keeps what the catalog last said waits on each reader. It reads the catalog again when the catalog's event says that changed, and on a clock as the net (${events}). The catalog stays the source, and what Beacon keeps can be thrown away and read again.`, confidence: 'leaning' } },
    `${inbox} says the Inbox asks the catalog on each page and keeps no copy. ${events} says a member never asks another member on every page for what an event could tell it, and keeps what it shows. One page cannot do both.`,
    `The code follows ${inbox} today. \`catalog/ask.ts\` calls the catalog with a two second limit, and the Inbox and the rail badge read through it. So each of those pages waits on another member. ${events} was accepted four days after ${inbox}.`,
    `Keep ${events} and swap the one passage. The rest of ${inbox} stands: the rows, deciding through the record's own actions, and agents read while people decide. Only the list of what waits is kept.`,
    `${inbox} already weighed a kept copy and turned it down: a second copy of every approval goes stale. A kept list can show an approval someone already gave, until the event or the clock catches up. At a small estate the live read costs little, and it is always right.`,
  );

  // 3: a merge into a new record that replaces both.
  const three = await record({ title: 'Retries are three', decision: 'Every call retries three times.' });
  const backoff = await record({ title: 'Retries back off', decision: 'Every call backs off and retries five times.' });
  const merged = ((await call(ada.headers, 'POST', `/decisions/${three}/supersede`, { ...BASE, status: 'proposed', deciders: [ada.email], title: 'Retries back off three times', decision: 'Every call backs off and retries three times. The wait doubles each time, from one second.', changes: 'none' })) as { new: { ref: string } }).new.ref;
  await file({ records: [three, backoff], passages: [{ record: three, quote: 'retries three times' }, { record: backoff, quote: 'retries five times' }], pick: { way: 'blend', by: merged, confidence: 'sure' } }, 'One says three tries, the other five.', 'The client retries three times and backs off.', `${merged} says both: back off, three times.`, 'Five tries ride out a longer outage.');

  // 4: a fix Ada declined, waiting for a better one; 5: one she settled.
  const weekly = await record({ title: 'Logs stay a week', decision: 'Logs are kept seven days.' });
  const monthly = await record({ title: 'Logs stay a month', decision: 'Logs are kept thirty days.' });
  await file({ records: [weekly, monthly], passages: [{ record: weekly, quote: 'Logs are kept seven days.' }, { record: monthly, quote: 'Logs are kept thirty days.' }], pick: { way: 'amend', keep: monthly, amend: weekly, old: 'Logs are kept seven days.', new: `Logs are kept thirty days (${monthly}).`, confidence: 'split' } }, 'A week and a month cannot both hold.', 'The store keeps logs fourteen days today.', 'The longer one covers an incident review.', 'A month of logs costs four times a week.');
  await call(ada.headers, 'POST', '/conflicts/4/rule', { decline: 'Neither matches the fourteen days the store keeps.' });
  const sized = await record({ title: 'Size is a label', decision: 'An item is sized by its size label.' });
  const field = await record({ title: 'Size is a field', decision: 'An item is sized by its size field.' });
  await file({ records: [sized, field], passages: [{ record: sized, quote: 'An item is sized by its size label.' }, { record: field, quote: 'An item is sized by its size field.' }], pick: { way: 'amend', keep: field, amend: sized, old: 'An item is sized by its size label.', new: `An item is sized by its size field (${field}).`, confidence: 'sure' } }, 'A label and a field cannot both size an item.', 'The forecast reads the field.', 'The field is what the forecast reads.', 'A label is quicker to set by hand.');
  await call(ada.headers, 'POST', '/conflicts/5/rule', { accept: true });
}
