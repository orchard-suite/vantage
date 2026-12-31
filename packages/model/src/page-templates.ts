/**
 * The page templates Vantage ships (VAN-3046). Each is the Markdown a new
 * page starts as: a `##` heading for each section, and under it what the
 * writer says there.
 */
import type { PageTemplate } from './schema-template.ts';

/** A template ready to use: what it is for, who reads its pages, and the page a new one starts as. */
export interface TemplateText extends PageTemplate {
  readonly title: string;
  readonly text: string;
}

const page = (parts: readonly (readonly [heading: string, anchor: string, says: string])[]): string => `${parts.map(([heading, anchor, says]) => `## ${heading} {#${anchor}}\n\n${says}`).join('\n\n')}\n`;

export const SHIPPED_TEMPLATES: Readonly<Record<string, TemplateText>> = {
  'meeting-notes': {
    title: 'Meeting notes',
    line: 'Keep what a meeting decided and who does what next',
    audience: 'The people who were there, and anyone who has to act on it',
    optional: ['open-questions'],
    fields: [
      { id: 'date', name: 'Date', type: 'date' },
      { id: 'attendees', name: 'Attendees', type: 'person' },
      { id: 'series', name: 'Series', type: 'text' },
    ],
    text: page([
      ['When and who', 'when-and-who', 'Who called the meeting, and who should read this.'],
      ['What we came to settle', 'agenda', 'The questions the meeting was for, in a line each.'],
      ['What we decided', 'decisions', '- One decision to a line, with the reason. Name the record where there is one.'],
      ['Who does what next', 'next-steps', '- [ ] The act, who does it, and by when. Name the item where there is one.'],
      ['Open questions', 'open-questions', 'What nobody could answer, and who will find out.'],
    ]),
  },
  'how-to': {
    title: 'How-to',
    line: 'Show a person how to get one thing done',
    audience: 'Someone doing this for the first time',
    optional: ['if-it-goes-wrong'],
    text: page([
      ['What you get', 'what-you-get', 'What is done when you finish, in one or two sentences.'],
      ['Before you start', 'before-you-start', 'What a reader needs in hand: access, a tool, a fact.'],
      ['Steps', 'steps', '1. One act to a step, starting with the verb.\n2. Say what the reader sees after a step that changes something.'],
      ['Check that it worked', 'check', 'What to look at, and what it shows when all is well.'],
      ['If it goes wrong', 'if-it-goes-wrong', 'The faults people meet most, and the way out of each.'],
    ]),
  },
  runbook: {
    title: 'Runbook',
    line: 'Tell whoever is on call what to do when an alert fires',
    audience: 'Whoever is on call, in a hurry, who may not know the system',
    text: page([
      ['When to use this', 'when-to-use', 'The alert or the sign that brings a person here, and what it means for the people who use the system.'],
      ['What it touches', 'what-it-touches', 'The parts of the system this is about, each named as its box, and who owns them.'],
      ['Find the cause', 'find-the-cause', '1. What to look at first, and what it shows when it is well.\n2. What each other answer means, and which fix it points to.'],
      ['Fix it', 'fix-it', '1. One act to a step, with the exact command or button.'],
      ['Check that it is fixed', 'check', 'What to look at, and how long it takes to settle.'],
      ['Undo it', 'undo', 'How to put back what the fix changed.'],
      ['Who to call', 'who-to-call', 'Who to wake when this does not work, and what to tell them.'],
    ]),
  },
  postmortem: {
    title: 'Postmortem',
    line: 'Learn from something that broke',
    audience: 'The team that runs the system, and the people it let down',
    optional: ['what-went-well'],
    text: page([
      ['What happened', 'what-happened', 'The whole story in three or four sentences, for someone who was not there.'],
      ['Who it hurt', 'impact', 'Who could not do what, how many of them, and for how long.'],
      ['Timeline', 'timeline', '| When | What happened |\n|---|---|\n| The time, with its zone | What a person or a machine saw or did |'],
      ['Why it broke', 'cause', 'The cause, and what proves it. Name what let it happen, never who.'],
      ['How it was fixed', 'fix', 'What ended it, and how you know it ended.'],
      ['What went well', 'what-went-well', 'What kept it from being worse.'],
      ['What we change', 'actions', '- The change, the item that tracks it, and who owns it.'],
    ]),
  },
  dashboard: {
    title: 'Dashboard',
    line: 'Show where a piece of work stands, on one page that people come back to',
    audience: 'Everyone who follows the work, and has a minute',
    optional: ['risks'],
    fields: [
      { id: 'status', name: 'Status', type: 'choice', choices: ['On track', 'At risk', 'Off track', 'Done'] },
      { id: 'owner', name: 'Owner', type: 'owner' },
      { id: 'goals', name: 'Goals', type: 'link' },
    ],
    text: page([
      ['Where it stands', 'standing', 'The answer in two or three sentences: is it well, and what changed since the last look.'],
      ['The numbers', 'numbers', 'The few numbers that show it, each with what it should be. Show a chart or a list of open work where there is one.'],
      ['What is next', 'next', 'What ships next, and when.'],
      ['What could go wrong', 'risks', 'Each risk in a line, with who watches it.'],
    ]),
  },
  'person-page': {
    title: 'Person page',
    line: 'Tell people who someone is and what to ask them',
    audience: 'Anyone about to work with this person',
    optional: ['good-to-know'],
    fields: [{ id: 'person', name: 'Person', type: 'person' }],
    text: page([
      ['What to ask them', 'ask', 'The questions this person is the one to answer.'],
      ['What they work on', 'work', 'What they run, build, or look after now, each with its link.'],
      ['How to reach them', 'reach', 'Where they answer first, and when they are at work.'],
      ['Good to know', 'good-to-know', 'How they like to work, in their own words.'],
    ]),
  },
  'system-overview': {
    title: 'System overview',
    line: 'Explain what a system is, what it is made of, and how it runs',
    audience: 'An engineer who has never seen the system',
    text: page([
      ['What it does', 'what-it-does', 'What the system is for, who uses it, and what they could not do without it.'],
      ['The picture', 'picture', 'Show the diagram that explains it best, and say what to look at in it.'],
      ['Its parts', 'parts', 'What each part does, one short paragraph to a part, each named as its box.'],
      ['How a request moves', 'flow', 'Follow one real request from start to end.'],
      ['How it runs', 'how-it-runs', 'Where it runs, how a change reaches it, and how you see that it is well.'],
      ['Why it is built this way', 'decisions', 'The choices that shaped it, each with the record that holds it.'],
      ['Who owns it', 'owner', 'The team that answers for it, and where to ask.'],
    ]),
  },
  'onboarding-guide': {
    title: 'Onboarding guide',
    line: 'Take a new person from their first day to useful work',
    audience: 'Someone who joined this week',
    text: page([
      ['What this team does', 'what-we-do', 'What the team is for and who it serves, in words from outside the team.'],
      ['Who is who', 'people', 'The people to know, and what to ask each of them.'],
      ['Get set up', 'set-up', '- [ ] Each account, tool, and place to ask for access, with its link.'],
      ['Your first week', 'first-week', '1. What to read, who to meet, and one small thing to finish.'],
      ['How we work', 'how-we-work', 'Where work lives, how it is picked up, and how it ships.'],
      ['Words you will hear', 'words', "The team's own words, each with what it means."],
      ['Where to ask', 'where-to-ask', 'Where to ask a question, and who answers.'],
    ]),
  },
};
