/**
 * Sprout's tool for an Orrery action's form (VAN-5109): it opens the form in
 * the chat with what the person said filled in, and adds to it as they say
 * more. Held only where the hub may show the catalog's pages. An agent on
 * its person's own machine takes the same tool by the hub's door
 * (mcp/form-tools.ts).
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { catalogFrames } from '../catalog/setting.ts';
import { openForm, type FormInput } from './form.ts';
import { refused } from './offer-tools.ts';

export const FORM_TOOL = 'fill_form';

/** What the tool does, answering what Sprout reads; undefined where the hub shows no catalog's form. */
export type FormDoor = ((input: FormInput) => Promise<string>) | undefined;

/** What Sprout reads once the form shows. */
const SHOWN =
  "The person sees the form under your answer, with what you gave filled in, and a count of what is left. In your answer say, in a sentence or two of plain words, that you filled in what they told you and what is still needed, and that they can type it there or tell you. Ask for only what must be answered. Never say it was sent, asked for, or done: only their own Submit does that, and you hear with their next message what they did. Do not repeat the form's answers, and never say this tool's name or an input's. When nothing is missing, say that it is ready for them to check and submit.";

/** What the tool is called for, and what it takes, whichever server lists it. */
export const FORM = {
  description:
    "Open the form of an Orrery self-service action in this chat, filled in with what the person told you, for them to finish and submit there: a new account, access to an app, closing an account, or anything else Orrery does when a person asks. When someone who is here asks for such an action, this is the way: do not run the action yourself, do not send them to Orrery, and do not ask for the answers before the form is open. Fill in only what they said and what you looked up for them, such as a person's key; never guess an answer. Call it again with the new answers as they tell you more: it adds to the form that is open, and keeps what they typed. It answers what is still to fill in, with the choices each question takes. An action you name wrong answers the ones they may run.",
  inputSchema: {
    action: z.string().min(1).max(200).describe('The action, by its id or its title in Orrery'),
    on: z.string().max(400).optional().describe('The thing it runs on, as <blueprint>:<key>, when the action runs on one'),
    inputs: z.record(z.string(), z.unknown()).optional().describe('Answers, each by its input\'s name: text, a number, true or false, a date as YYYY-MM-DD, a thing by its key, or a list where it takes several. null empties one'),
    about: z.string().max(120).optional().describe('Who or what it is for, in a few words, such as "Jane Doe". It goes beside the title'),
  },
};

/** Opens the form, and says what Sprout reads once it shows. */
export async function shownForm(ctx: AppContext, p: Principal, conversationId: string, input: FormInput): Promise<string> {
  const { card, left } = await openForm(ctx, p, conversationId, input);
  return `The form ${card.title} (${card.action}) shows. ${left.length ? `Not filled in yet, by name:\n${left.map((l) => `- ${l}`).join('\n')}\n` : 'Everything it asks is filled in. '}${SHOWN}`;
}

/** The door for one conversation of a person's. */
export const formDoor = (ctx: AppContext, p: Principal, conversationId: string): FormDoor =>
  catalogFrames(ctx.config).length ? (input) => shownForm(ctx, p, conversationId, input) : undefined;

/** Adds the tool to Sprout's own server. */
export function registerFormTool(server: McpServer, open: NonNullable<FormDoor>): void {
  server.registerTool(FORM_TOOL, FORM, async (args) => refused(() => open(args)));
}
