/**
 * The firsts (VAN-5102): one small badge for the first time a person does a
 * thing. Each is a choice a person made, never a page they opened, and an
 * empty one never counts. `start` is where Try next sends them: a place,
 * or words for their chief of staff, which wait in the box unsent.
 */
import type { IconName } from '../web/icons.ts';
import type { Part } from './catalog.ts';

export const SETS = ['Make it yours', 'Meet Sprout', 'Sprout and Microsoft 365', 'Meet your chief of staff', 'Plan it and run it', 'At the service desk', 'Every day', 'For admins'] as const;
export type FirstSet = (typeof SETS)[number];

/** What only some people have: a hub that runs Sprout, a sign-in to Microsoft 365, a hand in who works here. */
export type Need = 'sprout' | 'office' | 'admin';
const SET_NEEDS: Readonly<Partial<Record<FirstSet, readonly Need[]>>> = { 'Meet Sprout': ['sprout'], 'Sprout and Microsoft 365': ['sprout', 'office'], 'Meet your chief of staff': ['sprout'], 'For admins': ['admin'] };
/** What a person must have to earn a first; one they cannot earn is never shown to them. */
export const needsOf = (f: First): readonly Need[] => SET_NEEDS[f.set] ?? ('at' in f.start && f.start.at.startsWith('/settings/sprout/') ? ['sprout'] : []);

/** The guide page that teaches a set; a first of its own says a nearer page in its `start` or its features. */
export const SET_PAGES: Readonly<Partial<Record<FirstSet, string>>> = { 'Make it yours': 'your-sprout', 'Meet Sprout': 'sprout', 'Sprout and Microsoft 365': 'sprout-tools', 'Meet your chief of staff': 'chief-of-staff', 'Plan it and run it': 'plans', 'At the service desk': 'service-desk' };

/** What the chief of staff's card always offers to ask, on a quiet day and on one it has not started. */
export const CHIEF_ASKS = ['What waits on me?', 'What should I do next?'] as const;

export type Start = { readonly at: string; readonly says: string } | { readonly ask: string };

export interface First {
  readonly id: string;
  readonly name: string;
  readonly set: FirstSet;
  /** The part of the guide whose color its pin wears. */
  readonly part: Part;
  readonly icon: IconName;
  readonly deed: string;
  readonly does: string;
  readonly won?: string;
  readonly start: Start;
  /** The features it covers that no badge does. */
  readonly features?: readonly string[];
}

export const FIRSTS: readonly First[] = [
  // Make it yours.
  { id: 'nice-to-meet-you', name: 'Nice to Meet You', set: 'Make it yours', part: 'Your account', icon: 'user', deed: 'about-me', does: 'Tell Sprout who you are.', start: { at: '/settings/sprout/about', says: 'Tell Sprout' } },
  { id: 'speak-my-language', name: 'Speak My Language', set: 'Make it yours', part: 'Your account', icon: 'chat', deed: 'talk-card', does: 'Choose how Sprout talks to you.', start: { at: '/settings/sprout/talk', says: 'Choose how' } },
  { id: 'in-your-own-words', name: 'In Your Own Words', set: 'Make it yours', part: 'Your account', icon: 'pencil', deed: 'own-words', does: 'Write your first custom instructions for Sprout.', start: { at: '/settings/sprout/words', says: 'Write them' } },
  { id: 'sounds-like-you', name: 'Sounds Like You', set: 'Make it yours', part: 'Your account', icon: 'quote', deed: 'voice-kept', does: 'Let Sprout study how you write, and keep one thing it noticed.', start: { at: '/settings/sprout/voice', says: 'Open your voice' } },
  { id: 'mail-rules', name: 'Mail Rules', set: 'Make it yours', part: 'Your account', icon: 'mail', deed: 'mail-card', does: 'Tell Sprout which mail matters and which never does.', start: { at: '/settings/sprout/mail', says: 'Open the mail card' } },
  { id: 'my-kind-of-week', name: 'My Kind of Week', set: 'Make it yours', part: 'Your account', icon: 'calendar', deed: 'week-card', does: 'Tell Sprout about your work, or your week.', start: { at: '/settings/sprout/week', says: 'Open the week card' } },
  { id: 'right-voice', name: 'Right Voice', set: 'Make it yours', part: 'Your account', icon: 'sliders', deed: 'voice', does: 'Pick a persona or a model for a talk with Sprout.', start: { at: '/settings/sprout/engine', says: 'Pick one' } },
  { id: 'front-page', name: 'Front Page', set: 'Make it yours', part: 'Your account', icon: 'grid', deed: 'front-page', does: 'Choose what Today shows, and how big.', start: { at: '/', says: 'Open Today' } },
  { id: 'front-door', name: 'Front Door', set: 'Make it yours', part: 'Your account', icon: 'home', deed: 'front-door', does: 'Pick the page you start on.', start: { at: '/settings/preferences', says: 'Pick a page' } },
  { id: 'fresh-paint', name: 'Fresh Paint', set: 'Make it yours', part: 'Your account', icon: 'sun', deed: 'paint', does: 'Pick light or dark, or how tight your lists are.', start: { at: '/settings/preferences#appearance', says: 'Pick a look' } },
  { id: 'volume-knob', name: 'Volume Knob', set: 'Make it yours', part: 'Your account', icon: 'bell', deed: 'volume', does: 'Choose what news reaches you, and what does not.', start: { at: '/settings/notifications', says: 'Choose your news' }, features: ['notifications'] },
  { id: 'safe-hands', name: 'Safe Hands', set: 'Make it yours', part: 'Your account', icon: 'users', deed: 'deputy', does: 'Name a deputy for a time when you are away.', start: { at: '/settings/preferences#away', says: 'Name a deputy' } },
  // Meet Sprout.
  { id: 'point-and-ask', name: 'Point and Ask', set: 'Meet Sprout', part: 'Work with agents', icon: 'target', deed: 'point-and-ask', does: 'Select words on a page and ask Sprout about them.', start: { at: '/guide/sprout-tools#ask-about-part-of-a-page', says: 'Show me how' } },
  { id: 'here-look', name: 'Here, Look', set: 'Meet Sprout', part: 'Work with agents', icon: 'camera', deed: 'here-look', does: 'Give Sprout a file or a picture.', start: { at: '/sprout', says: 'Open Sprout' } },
  { id: 'red-pen', name: 'Red Pen', set: 'Meet Sprout', part: 'Work with agents', icon: 'pen', deed: 'red-pen', does: 'Mark up a page or a slide, and send it all to Sprout.', start: { at: '/guide/comments', says: 'Show me how' } },
  { id: 'say-it-simply', name: 'Say It Simply', set: 'Meet Sprout', part: 'Work with agents', icon: 'bulb', deed: 'explained', does: 'Press Explain on a card you do not understand.', start: { at: '/inbox', says: 'Open the Inbox' } },
  { id: 'side-question', name: 'Side Question', set: 'Meet Sprout', part: 'Work with agents', icon: 'fork', deed: 'side-question', does: 'Ask something small in a side talk.', start: { at: '/sprout', says: 'Open Sprout' } },
  { id: 'take-two', name: 'Take Two', set: 'Meet Sprout', part: 'Work with agents', icon: 'undo', deed: 'take-two', does: 'Go back to an earlier message, and try again from there.', start: { at: '/sprout', says: 'Open Sprout' } },
  { id: 'short-version', name: 'Short Version', set: 'Meet Sprout', part: 'Work with agents', icon: 'type', deed: 'short-version', does: 'Have Sprout sum up an item or an epic.', start: { at: '/orchestrate', says: 'Open your work' } },
  { id: 'right-room', name: 'Right Room', set: 'Meet Sprout', part: 'Work with agents', icon: 'spaces', deed: 'right-room', does: 'Start a talk with Sprout inside a space, so it follows that space.', start: { at: '/library', says: 'Pick a space' } },
  { id: 'shortcut', name: 'Shortcut', set: 'Meet Sprout', part: 'Work with agents', icon: 'key', deed: 'shortcut', does: 'Use one of the / commands in a talk.', start: { at: '/sprout', says: 'Open Sprout' } },
  { id: 'ask-out-loud', name: 'Ask Out Loud', set: 'Meet Sprout', part: 'Work with agents', icon: 'at', deed: 'asked-sprout-aloud', does: 'Ask Sprout in a comment that everyone can see.', start: { at: '/guide/comments', says: 'Show me how' } },
  { id: 'hand-on-the-wheel', name: 'Hand on the Wheel', set: 'Meet Sprout', part: 'Work with agents', icon: 'steer', deed: 'steered', does: 'Send a note to an agent while it works.', start: { at: '/orchestrate', says: 'See who is working' } },
  { id: 'long-leash', name: 'Long Leash', set: 'Meet Sprout', part: 'Work with agents', icon: 'out', deed: 'long-leash', does: 'Let an agent do one kind of thing without asking you.', start: { at: '/settings/agents', says: 'Pick an agent' } },
  { id: 'test-drive', name: 'Test Drive', set: 'Meet Sprout', part: 'Work with agents', icon: 'play', deed: 'test-drive', does: 'Run a job right now, to see what it does.', start: { at: '/settings/jobs', says: 'Open your jobs' } },
  { id: 'tool-belt', name: 'Tool Belt', set: 'Meet Sprout', part: 'Work with agents', icon: 'wrench', deed: 'tool-used', does: 'Give Sprout a tool from outside Vantage, and have it use it.', start: { at: '/guide/sprout-tools', says: 'Show me how' }, features: ['sprout-tools'] },
  { id: 'plugged-in', name: 'Plugged In', set: 'Meet Sprout', part: 'Work with agents', icon: 'code', deed: 'own-agent', does: 'Connect your own agent, and have it do one thing here.', start: { at: '/guide/connect-agents', says: 'Show me how' }, features: ['tokens'] },
  { id: 'home-base', name: 'Home Base', set: 'Meet Sprout', part: 'Work with agents', icon: 'monitor', deed: 'home-base', does: 'Let agents work on a machine of yours.', start: { at: '/settings/tokens', says: 'Name a machine' }, features: ['hosts'] },
  // Sprout and Microsoft 365.
  { id: 'all-in-one-day', name: 'All in One Day', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'calendar', deed: 'm365', does: 'Connect Microsoft 365, so your calendar, mail, and Teams show on Today.', start: { at: '/', says: 'Open Today' } },
  { id: 'you-have-mail', name: 'You Have Mail', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'mail', deed: 'mail-found', does: 'Sprout finds something in your mail for you.', won: 'Sprout found something in your mail for you.', start: { ask: 'What is new in my mail that needs me?' } },
  { id: 'signed-and-sealed', name: 'Signed and Sealed', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'send', deed: 'mail-sent', does: 'Sprout writes a mail, and you press Send.', won: 'Sprout wrote a mail, and you pressed Send.', start: { ask: 'Write a short mail for me to send.' } },
  { id: 'well-prepared', name: 'Well Prepared', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'clock', deed: 'calendar-read', does: 'Sprout uses your calendar to get you ready.', won: 'Sprout used your calendar to get you ready.', start: { ask: 'What is on my calendar next, and what do I need for it?' } },
  { id: 'in-the-loop', name: 'In the Loop', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'chat', deed: 'teams-found', does: 'Sprout finds something in your Teams chats.', won: 'Sprout found something in your Teams chats.', start: { ask: 'What did people say to me in Teams today?' } },
  { id: 'message-sent', name: 'Message Sent', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'enter', deed: 'teams-sent', does: 'Sprout writes a Teams message, and you press Send.', won: 'Sprout wrote a Teams message, and you pressed Send.', start: { ask: 'Write a Teams message for me to send.' } },
  { id: 'open-drive', name: 'Open Drive', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'briefcase', deed: 'file-opened', does: 'Sprout reads or changes one of your own files.', won: 'Sprout read or changed one of your own files.', start: { ask: 'Find a file of mine from this week and tell me what is in it.' } },
  { id: 'outlook-sidekick', name: 'Outlook Sidekick', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'inbox', deed: 'in-outlook', does: 'Use the Sprout panel in Outlook.', start: { at: '/guide/sprout-tools#use-sprout-in-outlook', says: 'Show me how' } },
  { id: 'mail-to-work', name: 'Mail to Work', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'hammer', deed: 'mail-to-work', does: 'Press Send to Chief of Staff on an email in Outlook.', start: { at: '/guide/sprout-tools#use-sprout-in-outlook', says: 'Show me how' } },
  { id: 'word-for-word', name: 'Word for Word', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'type', deed: 'in-word', does: 'Use the Sprout panel in Word.', start: { at: '/guide/sprout-tools#use-sprout-in-word-excel-and-powerpoint', says: 'Show me how' } },
  { id: 'it-all-adds-up', name: 'It All Adds Up', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'chart', deed: 'in-excel', does: 'Use the Sprout panel in Excel.', start: { at: '/guide/sprout-tools#use-sprout-in-word-excel-and-powerpoint', says: 'Show me how' } },
  { id: 'next-slide', name: 'Next Slide', set: 'Sprout and Microsoft 365', part: 'Your day', icon: 'deck', deed: 'in-powerpoint', does: 'Use the Sprout panel in PowerPoint.', start: { at: '/guide/sprout-tools#use-sprout-in-word-excel-and-powerpoint', says: 'Show me how' } },
  // Meet your chief of staff.
  { id: 'morning-chief', name: 'Morning, Chief', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'star', deed: 'morning-chief', does: 'Ask your chief of staff what is next.', start: { ask: 'What should I do next?' } },
  { id: 'say-the-word', name: 'Say the Word', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'flag', deed: 'say-the-word', does: 'Tell it to start something by name, and see it start.', start: { ask: 'Start the next thing that is ready.' } },
  { id: 'two-birds', name: 'Two Birds', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'layers', deed: 'two-birds', does: 'Start two or more things with one sentence.', start: { ask: 'Start the next two things that are ready.' } },
  { id: 'call-me-back', name: 'Call Me Back', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'phone', deed: 'call-me-back', does: 'Start something from the talk, and hear back there when it is done.', won: 'You started something from the talk, and heard back there when it was done.', start: { ask: 'Start the next thing that is ready, and tell me when it is done.' } },
  { id: 'how-is-it-going', name: 'How Is It Going?', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'clock', deed: 'how-is-it', does: 'Ask how a piece of work is going, while it is still going.', start: { ask: 'How is the work going right now?' } },
  { id: 'catch-that', name: 'Catch That', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'bulb', deed: 'catch-that', does: 'Say an idea, and have it become a work item in the right place.', start: { ask: 'I have an idea to write down: ' } },
  { id: 'take-a-note', name: 'Take a Note', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'record', deed: 'took-a-note', does: 'Tell it what you decided, and see it written down.', start: { ask: 'I decided something. Write it down: ' } },
  { id: 'pass-it-on', name: 'Pass It On', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'send', deed: 'pass-it-on', does: 'Have it pass your words to an agent that is working.', start: { ask: 'Tell the agent that is working: ' } },
  { id: 'roll-call', name: 'Roll Call', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'users', deed: 'roll-call', does: 'Ask what each of your chats is working on.', start: { ask: 'What is each of my chats working on?' } },
  { id: 'word-gets-around', name: 'Word Gets Around', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'chat', deed: 'word-gets-around', does: 'Have it tell one chat what another one needs to know.', start: { ask: 'Tell my other chat: ' } },
  { id: 'one-stop', name: 'One Stop', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'check', deed: 'one-stop', does: 'Answer a card right inside the talk.', start: { ask: 'What waits on me?' }, features: ['inbox'] },
  { id: 'whole-handful', name: 'Whole Handful', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'rows', deed: 'whole-handful', does: 'Tick a few items in a list, and hand them all to it at once.', start: { at: '/orchestrate?tab=work', says: 'Tick a few' } },
  { id: 'clear-the-way', name: 'Clear the Way', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'path', deed: 'clear-the-way', does: 'Ask what must finish before something can ship.', start: { ask: 'What must finish before this can ship: ' } },
  { id: 'ready-to-sign', name: 'Ready to Sign', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'pen', deed: 'ready-to-sign', does: 'Tell it to run a plan, and give your yes when it brings you the plan.', won: 'You told it to run a plan, and gave your yes when it brought you the plan.', start: { ask: 'Run my next plan. I will say yes when you bring it.' } },
  { id: 'quick-question', name: 'Quick Question', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'help', deed: 'quick-question', does: 'Type a question in the search box, and let it answer.', start: { at: '/search', says: 'Open search' } },
  { id: 'field-office', name: 'Field Office', set: 'Meet your chief of staff', part: 'Plan and run a program', icon: 'monitor', deed: 'field-office', does: 'Type /orchestrate in your own coding agent, and have it catch you up.', start: { at: '/guide/chief-of-staff', says: 'Show me how' } },
  // Plan it and run it.
  { id: 'say-the-plan', name: 'Say the Plan', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'quote', deed: 'say-the-plan', does: 'Describe a plan in your own words, and have an agent draft it.', start: { at: '/orchestrate', says: 'Make a plan' } },
  { id: 'head-start', name: 'Head Start', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'list', deed: 'head-start', does: 'Make a plan from a saved view, an epic, or items you ticked.', start: { at: '/orchestrate', says: 'Make a plan' } },
  { id: 'fresh-eyes', name: 'Fresh Eyes', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'refresh', deed: 'fresh-eyes', does: 'Refresh a plan, and apply something the agent found.', start: { at: '/orchestrate', says: 'Open your plans' } },
  { id: 'green-light', name: 'Green Light', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'play', deed: 'green-light', does: 'Press Start on a plan.', start: { at: '/orchestrate', says: 'Open your plans' } },
  { id: 'save-the-dates', name: 'Save the Dates', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'calendar', deed: 'save-the-dates', does: 'Give a plan a first and a last day. Now it is a sprint.', start: { at: '/orchestrate', says: 'Open your plans' } },
  { id: 'on-repeat', name: 'On Repeat', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'sort', deed: 'on-repeat', does: 'Set a sprint to come round again by itself.', start: { at: '/orchestrate', says: 'Open your plans' } },
  { id: 'all-aboard', name: 'All Aboard', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'road', deed: 'all-aboard', does: 'Start a whole epic with one press.', start: { at: '/orchestrate', says: 'Pick an epic' } },
  { id: 'bite-size', name: 'Bite-Size', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'fork', deed: 'bite-size', does: 'Split a big piece of work into parts.', start: { at: '/orchestrate', says: 'Pick something big' } },
  { id: 'after-you', name: 'After You', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'pause', deed: 'after-you', does: 'Say that one thing must wait for another.', start: { at: '/orchestrate?tab=map', says: 'Open the map' } },
  { id: 'first-in-line', name: 'First in Line', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'updown', deed: 'first-in-line', does: 'Put one epic ahead of the others.', start: { at: '/orchestrate', says: 'Open the order' } },
  { id: 'off-the-map', name: 'Off the Map', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'globe', deed: 'off-the-map', does: 'Tick tiles on the map, and plan them together.', start: { at: '/orchestrate?tab=map', says: 'Open the map' } },
  { id: 'big-day', name: 'Big Day', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'timeline', deed: 'big-day', does: 'Make a milestone, and link the work that must be done by then.', start: { at: '/guide/epics', says: 'Show me how' } },
  { id: 'once-more', name: 'Once More', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'copy', deed: 'once-more', does: 'Press Start one like this on an epic that is finished.', start: { at: '/orchestrate', says: 'Open your plans' } },
  { id: 'right-for-the-job', name: 'Right for the Job', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'bee', deed: 'right-for-the-job', does: 'Pick which agent builds something.', start: { at: '/orchestrate', says: 'Pick something' } },
  { id: 'shape-first', name: 'Shape First', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'diagram', deed: 'shape-first', does: 'Press Shape this, and read the plan before anything is built.', start: { at: '/orchestrate', says: 'Pick something' } },
  { id: 'road-show', name: 'Road Show', set: 'Plan it and run it', part: 'Plan and run a program', icon: 'deck', deed: 'road-show', does: 'Put a roadmap on a page or a slide.', start: { at: '/guide/roadmap', says: 'Show me how' } },
  // At the service desk.
  { id: 'ask-away', name: 'Ask Away', set: 'At the service desk', part: 'Service desk', icon: 'send', deed: 'asked-team', does: 'Ask a team for something.', start: { at: '/request', says: 'Open the form' } },
  { id: 'by-mail', name: 'By Mail', set: 'At the service desk', part: 'Service desk', icon: 'mail', deed: 'asked-by-mail', does: 'Ask a team for something by email.', start: { at: '/guide/requests#by-email', says: 'Show me how' } },
  { id: 'say-it-for-me', name: 'Say It for Me', set: 'At the service desk', part: 'Service desk', icon: 'bee', deed: 'asked-by-agent', does: 'Have your agent send a request for you.', start: { at: '/guide/requests#ask-in-chat', says: 'Show me how' } },
  { id: 'sleep-on-it', name: 'Sleep on It', set: 'At the service desk', part: 'Service desk', icon: 'moon', deed: 'draft-sent', does: 'Save a request as a draft, and send it later.', start: { at: '/request', says: 'Open the form' } },
  { id: 'plus-one', name: 'Plus One', set: 'At the service desk', part: 'Service desk', icon: 'users', deed: 'added-person', does: 'Add another person to a request, so they hear each step too.', start: { at: '/guide/requests#add-a-person', says: 'Show me how' } },
  { id: 'one-more-thing', name: 'One More Thing', set: 'At the service desk', part: 'Service desk', icon: 'pencil', deed: 'said-more', does: 'Add something you forgot to a request of yours.', start: { at: '/inbox?tab=requests', says: 'Open your requests' } },
  { id: 'not-quite', name: 'Not Quite', set: 'At the service desk', part: 'Service desk', icon: 'undo', deed: 'answered-back', does: 'Answer back when a request was closed and your problem was not solved.', start: { at: '/inbox?tab=requests', says: 'Open your requests' } },
  { id: 'never-mind', name: 'Never Mind', set: 'At the service desk', part: 'Service desk', icon: 'close', deed: 'withdrew', does: 'Withdraw a request that you no longer need.', start: { at: '/inbox?tab=requests', says: 'Open your requests' } },
  { id: 'wrong-door', name: 'Wrong Door', set: 'At the service desk', part: 'Service desk', icon: 'arrow', deed: 'sent-along', does: 'Send a request on to the team it belongs with.', start: { at: '/guide/work-the-desk#send-it-on', says: 'Show me how' } },
  { id: 'between-us', name: 'Between Us', set: 'At the service desk', part: 'Service desk', icon: 'lock', deed: 'team-note', does: 'Write a note on a request that only your team reads.', start: { at: '/guide/work-the-desk#write-a-note', says: 'Show me how' } },
  { id: 'second-signature', name: 'Second Signature', set: 'At the service desk', part: 'Service desk', icon: 'pen', deed: 'signed-off', does: 'Answer a request that waits for your approval.', start: { at: '/inbox', says: 'Open your Inbox' } },
  { id: 'press-and-done', name: 'Press and Done', set: 'At the service desk', part: 'Service desk', icon: 'play', deed: 'job-did-it', does: 'Accept a request that a job then does for you.', start: { at: '/guide/work-the-desk#answer-with-a-job', says: 'Show me how' } },
  { id: 'sorting-hat', name: 'Sorting Hat', set: 'At the service desk', part: 'Service desk', icon: 'grid', deed: 'own-types', does: 'Choose the types of request your team takes.', start: { at: '/guide/set-up-a-desk#types', says: 'Show me how' } },
  { id: 'help-yourself', name: 'Help Yourself', set: 'At the service desk', part: 'Service desk', icon: 'book', deed: 'desk-help', does: "Name your team's help pages, so people see them as they ask.", start: { at: '/guide/set-up-a-desk#help-pages', says: 'Show me how' } },
  { id: 'open-letterbox', name: 'Open Letterbox', set: 'At the service desk', part: 'Service desk', icon: 'inbox', deed: 'desk-mail', does: 'Give your space an address that takes requests by email.', start: { at: '/guide/set-up-a-desk#by-email', says: 'Show me how' } },
  { id: 'true-to-your-word', name: 'True to Your Word', set: 'At the service desk', part: 'Service desk', icon: 'clock', deed: 'desk-promise', does: 'Promise how soon your team answers a group of people.', start: { at: '/guide/set-up-a-desk#promises', says: 'Show me how' } },
  // Every day.
  { id: 'first-light', name: 'First Light', set: 'Every day', part: 'Track work', icon: 'sun', deed: 'answered', does: 'Answer the first thing that waited for you.', start: { at: '/inbox', says: 'Open the Inbox' }, features: ['today'] },
  { id: 'on-the-map', name: 'On the Map', set: 'Every day', part: 'Track work', icon: 'globe', deed: 'filled-in', does: 'Fill in your profile.', start: { at: '/settings/preferences', says: 'Fill it in' }, features: ['profile'] },
  { id: 'not-now', name: 'Not Now', set: 'Every day', part: 'Track work', icon: 'clock', deed: 'snoozed', does: 'Snooze something until a better time.', start: { at: '/inbox', says: 'Open the Inbox' } },
  { id: 'star-struck', name: 'Star Struck', set: 'Every day', part: 'Track work', icon: 'star', deed: 'starred', does: 'Star a space or a page you open often.', start: { at: '/library', says: 'Open the Library' } },
  { id: 'hey-you', name: 'Hey, You', set: 'Every day', part: 'Track work', icon: 'at', deed: 'mentioned', does: 'Mention a person, so they see it.', start: { at: '/guide/comments', says: 'Show me how' } },
  { id: 'high-five', name: 'High Five', set: 'Every day', part: 'Track work', icon: 'plus', deed: 'reacted', does: 'React to something a person wrote.', start: { at: '/guide/comments', says: 'Show me how' }, features: ['reactions'] },
  { id: 'aim-high', name: 'Aim High', set: 'Every day', part: 'Track work', icon: 'target', deed: 'aim-high', does: 'Make a goal.', start: { at: '/goals', says: 'Open Goals' } },
  { id: 'pulling-together', name: 'Pulling Together', set: 'Every day', part: 'Track work', icon: 'link', deed: 'pull-together', does: 'Link a piece of work to the goal it helps.', start: { at: '/goals', says: 'Open Goals' } },
  { id: 'spot-the-difference', name: 'Spot the Difference', set: 'Every day', part: 'Track work', icon: 'eye', deed: 'compared', does: 'Compare two versions of something.', start: { at: '/guide/versions', says: 'Show me how' } },
  { id: 'take-it-back', name: 'Take It Back', set: 'Every day', part: 'Track work', icon: 'undo', deed: 'undid', does: 'Undo something an agent did for you.', start: { at: '/orchestrate/today', says: 'See what agents did' } },
  { id: 'built-by-hand', name: 'Built by Hand', set: 'Every day', part: 'Track work', icon: 'layers', deed: 'panel', does: 'Build a dashboard panel of your own.', start: { at: '/library', says: 'Open a dashboard' } },
  { id: 'pinned', name: 'Pinned', set: 'Every day', part: 'Track work', icon: 'flag', deed: 'pinned', does: 'Pin an item, a goal, or a chart to a dashboard.', start: { at: '/library', says: 'Open a dashboard' } },
  { id: 'power-search', name: 'Power Search', set: 'Every day', part: 'Track work', icon: 'search', deed: 'power-search', does: 'Type a filter, such as owner: me state: open.', start: { at: '/search', says: 'Open search' } },
  { id: 'many-at-once', name: 'Many at Once', set: 'Every day', part: 'Track work', icon: 'rows', deed: 'many-at-once', does: 'Change many items in one go.', start: { at: '/orchestrate?tab=work', says: 'Open your work' } },
  { id: 'curtain-up', name: 'Curtain Up', set: 'Every day', part: 'Track work', icon: 'play', deed: 'presented', does: 'Present a deck on the full screen.', start: { at: '/library', says: 'Pick a deck' } },
  { id: 'to-go', name: 'To Go', set: 'Every day', part: 'Track work', icon: 'out', deed: 'exported', does: 'Export something as a PowerPoint, a PDF, or a picture.', start: { at: '/library', says: 'Pick something' }, features: ['export'] },
  { id: 'tidy-shelf', name: 'Tidy Shelf', set: 'Every day', part: 'Track work', icon: 'stack', deed: 'foldered', does: 'Put documents in a folder.', start: { at: '/library', says: 'Open the Library' } },
  // For admins.
  { id: 'tool-shop', name: 'Tool Shop', set: 'For admins', part: 'For admins', icon: 'plus', deed: 'tool-on', does: 'Turn on a tool for everyone.', start: { at: '/admin/tools', says: 'Open the tools' } },
  { id: 'house-voice', name: 'House Voice', set: 'For admins', part: 'For admins', icon: 'quote', deed: 'house-voice', does: 'Write what Sprout follows in a whole space.', start: { at: '/guide/instructions#write-one-for-a-whole-space', says: 'Show me how' } },
  { id: 'first-team', name: 'First Team', set: 'For admins', part: 'For admins', icon: 'org', deed: 'team', does: 'Make a team.', start: { at: '/admin/organization?tab=teams', says: 'Open Teams' } },
  { id: 'librarian', name: 'Librarian', set: 'For admins', part: 'For admins', icon: 'book', deed: 'registry', does: 'Set up a home for decision records.', start: { at: '/admin/records', says: 'Open the records' }, features: ['registries'] },
];
