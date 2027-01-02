/**
 * Every badge that levels up or is earned once (VAN-5102). Adding one is an
 * entry here: it looks back at what people already did, and ships with the
 * release. A level only moves up from what anyone has reached, and an entry
 * is never removed, only `retired`, so whoever holds it keeps it.
 *
 * `measure` says what is counted. A deed is something a person did, read
 * from the work itself (item-deeds.ts, person-deeds.ts, talk-deeds.ts) or
 * noted at the door where they did it (did.ts). `levels` holds bronze,
 * silver, and gold, then the count that ends each later round (ladder.ts).
 */
import type { IconName } from '../web/icons.ts';
import type { FirstSet } from './firsts.ts';

/** The guide's own parts, in its order, and the badges that look across all of them. */
export const PARTS = ['Start here', 'Your day', 'Write and share', 'Track work', 'Plan and run a program', 'Service desk', 'Decide', 'Work with agents', 'Your account', 'For admins'] as const;
export const ACROSS = 'Across everything';
export type Part = (typeof PARTS)[number] | typeof ACROSS;

/** Round: you did it. Seal: you learned it. Star: you mastered it. Moment: it happened once. Steady: you kept it up. About: badges about badges. */
export type Shape = 'round' | 'seal' | 'star' | 'moment' | 'steady' | 'about';

/** Runs and bests, worked out from the days deeds fell on (records.ts). */
export type RecordName = 'air' | 'years' | 'full-week' | 'page-a-day' | 'clear-desk' | 'question-a-day' | 'steady' | 'rise' | 'true' | 'best-night' | 'desk-weeks';

export type Measure =
  /** How many different things the deed was done to; with `thing`, whether it was done to that one. */
  | { readonly count: string; readonly thing?: string }
  /** The first is one's own act; after it, what came of the rest counts. */
  | { readonly first: string; readonly then: string }
  /** Every one of these things. */
  | { readonly holds: string; readonly things: readonly string[] }
  | { readonly record: RecordName }
  | { readonly firsts: 'all' | FirstSet | readonly string[] }
  /** Other badges: all of `held`, and enough of the rest. */
  | { readonly held: readonly string[]; readonly gold?: { readonly part?: Part; readonly of?: readonly string[]; readonly need: number }; readonly any?: { readonly of: readonly string[]; readonly need: number } }
  | { readonly about: 'held' | 'silver' | 'gold' | 'presses' | 'third-star' };

export interface Badge {
  readonly id: string;
  readonly name: string;
  readonly part: Part;
  readonly shape: Shape;
  /** An icon of the hub's own set (web/icons.ts). */
  readonly icon: IconName;
  readonly levels: readonly number[];
  readonly measure: Measure;
  readonly does: string;
  /** What whoever earned it reads, where `does` told as done would read wrong: one line, or the first level's and every later one's. `{n}` is the count they reached. */
  readonly won?: string | readonly [first: string, after: string];
  /** It goes on past gold, for whoever presses prestige: how its rounds grow past the last one written here. */
  readonly climb?: 'count' | 'record';
  /** Named on the All badges page only once earned. */
  readonly surprise?: true;
  readonly retired?: true;
  /** The features of orrery.yaml it covers. */
  readonly features?: readonly string[];
}

export const BADGES: readonly Badge[] = [
  // Start here.
  { id: 'quick-study', name: 'Quick Study', part: 'Start here', shape: 'seal', icon: 'bulb', levels: [1, 5, 50], measure: { count: 'quiz-right' }, does: 'Get this many Check what you know questions right, each a different one.', won: ['You got your first question of the guide right.', 'You got {n} different questions of the guide right.'], features: ['guide'] },
  { id: 'fresh-graduate', name: 'Fresh Graduate', part: 'Start here', shape: 'seal', icon: 'flag', levels: [1], measure: { count: 'part-done', thing: 'Start here' }, does: 'Read all {pages} pages of Start here and pass its quiz.', features: ['guide', 'search'] },
  { id: 'dean-of-vantage', name: 'Dean of Vantage', part: 'Start here', shape: 'seal', icon: 'star', levels: [1], measure: { held: ['fresh-graduate', 'daybreak-professor', 'professor-of-letters', 'work-professor', 'roadmap-professor', 'service-professor', 'professor-of-law', 'agent-professor', 'key-professor', 'house-professor'] }, does: 'Hold the ten badges that end each part of the guide. That is the whole guide.', features: ['guide'] },
  { id: 'still-sharp', name: 'Still Sharp', part: 'Start here', shape: 'seal', icon: 'refresh', levels: [1, 5, 20], measure: { count: 'quiz-again' }, does: 'Come back after a page changed and get its new question right.', features: ['guide'] },
  { id: 'explorer', name: 'Explorer', part: 'Start here', shape: 'round', icon: 'globe', levels: [10, 30, 60], measure: { firsts: 'all' }, does: 'Earn this many firsts.', features: ['search', 'favorites', 'library'] },
  { id: 'vantage-point', name: 'Vantage Point', part: 'Start here', shape: 'star', icon: 'target', levels: [1], measure: { held: ['dean-of-vantage'], any: { of: ['master-of-the-day', 'master-of-letters', 'master-of-work', 'master-of-roadmaps', 'master-of-service', 'master-of-decisions', 'master-of-agents', 'master-of-the-house'], need: 4 } }, does: 'Dean of Vantage, and any 4 of the Master badges. The top of the hill.', won: 'You are Dean of Vantage, and you hold four of the Master badges. The top of the hill.' },
  { id: 'question-a-day', name: 'Question a Day', part: 'Start here', shape: 'steady', icon: 'help', levels: [1, 2, 3], measure: { record: 'question-a-day' }, does: 'Get one guide question right every weekday, for this many weeks.' },
  { id: 'full-marks', name: 'Full Marks', part: 'Start here', shape: 'seal', icon: 'check', levels: [1, 4, 9], measure: { count: 'full-marks' }, does: 'Pass this many of the guide quizzes with every answer right. Try as often as you like.', won: ['You passed a guide quiz with every answer right.', 'You passed {n} of the guide quizzes with every answer right.'] },
  { id: 'fluent', name: 'Fluent', part: 'Start here', shape: 'seal', icon: 'type', levels: [10, 20, 30], measure: { count: 'word' }, does: 'Match this many Vantage words to what they mean. The guide teaches {words}.' },
  { id: 'hands-on', name: 'Hands On', part: 'Start here', shape: 'seal', icon: 'wrench', levels: [5, 20, 40], measure: { count: 'hands-on' }, does: 'Read a guide page, get its question right, and then do the thing it teaches.', won: ['You read a guide page, got its question right, and then did the thing it teaches.', 'You did what a guide page teaches, after its question was right, {n} times.'] },
  // Your day.
  { id: 'daybreak-professor', name: 'Daybreak Professor', part: 'Your day', shape: 'seal', icon: 'sun', levels: [1], measure: { count: 'part-done', thing: 'Your day' }, does: 'Read all {pages} pages of Your day and pass its quiz.' },
  { id: 'well-informed', name: 'Well Informed', part: 'Your day', shape: 'seal', icon: 'eye', levels: [1], measure: { count: 'path-done', thing: 'follow' }, does: 'Finish the guide path "I only follow along", with a question right on every page.' },
  { id: 'straight-talk', name: 'Straight Talk', part: 'Your day', shape: 'round', icon: 'chat', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'feedback' }, does: 'Say what was right or wrong with work done for you.', climb: 'count', features: ['delivered'] },
  { id: 'timekeeper', name: 'Timekeeper', part: 'Your day', shape: 'round', icon: 'clock', levels: [1, 12, 52, 104, 208, 416], measure: { count: 'timesheet' }, does: 'Send a finished week of time. Any weeks count, in a row or not.', climb: 'record', features: ['time'] },
  { id: 'own-view', name: 'Own View', part: 'Your day', shape: 'round', icon: 'grid', levels: [1, 5, 20, 100, 500, 2500], measure: { first: 'dashboard', then: 'dashboard-opened' }, does: 'Make a dashboard. After the first, count the ones other people opened.', won: ['You made your first dashboard.', '{n} dashboards of yours were opened by other people.'], climb: 'count', features: ['dashboards'] },
  { id: 'day-keeper', name: 'Day Keeper', part: 'Your day', shape: 'round', icon: 'calendar', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'journal' }, does: 'Add your own words to a journal day.', climb: 'count', features: ['journal', 'journal-pages'] },
  { id: 'master-of-the-day', name: 'Master of the Day', part: 'Your day', shape: 'star', icon: 'sun', levels: [1], measure: { held: ['daybreak-professor'], gold: { part: 'Your day', need: 3 } }, does: 'Daybreak Professor, and gold on any 3 badges of Your day.', won: 'You are a Daybreak Professor, and you hold gold on three badges of Your day.' },
  { id: 'clear-desk', name: 'Clear Desk', part: 'Your day', shape: 'steady', icon: 'inbox', levels: [1, 4, 12, 24, 48, 96], measure: { record: 'clear-desk' }, does: 'Answer all that waits for you, every weekday, for this many weeks in a row.', climb: 'record' },
  { id: 'unstuck', name: 'Unstuck', part: 'Your day', shape: 'round', icon: 'enter', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'unstuck' }, does: 'Answer a question that held work up, and see that work finish with proof.', climb: 'count' },
  // Write and share.
  { id: 'professor-of-letters', name: 'Professor of Letters', part: 'Write and share', shape: 'seal', icon: 'quote', levels: [1], measure: { count: 'part-done', thing: 'Write and share' }, does: 'Read all {pages} pages of Write and share and pass its quiz.' },
  { id: 'sharp-eye', name: 'Sharp Eye', part: 'Write and share', shape: 'seal', icon: 'search', levels: [1, 5, 20, 100, 500, 2500], measure: { count: 'guide-fixed' }, does: 'Say a guide page is wrong, and see it fixed.', climb: 'count', features: ['guide'] },
  { id: 'first-draft', name: 'First Draft', part: 'Write and share', shape: 'round', icon: 'page', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'page' }, does: 'Write a page with words in it. Pages a job wrote, or cut out of another page, do not count.', climb: 'count', features: ['documents', 'pages'] },
  { id: 'mapmaker', name: 'Mapmaker', part: 'Write and share', shape: 'round', icon: 'diagram', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'diagram' }, does: 'Make a diagram that passes its checks.', climb: 'count', features: ['new-diagram', 'editor', 'checks'] },
  { id: 'on-stage', name: 'On Stage', part: 'Write and share', shape: 'round', icon: 'deck', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'deck' }, does: 'Make a slide deck.', climb: 'count', features: ['decks'] },
  { id: 'house-style', name: 'House Style', part: 'Write and share', shape: 'round', icon: 'sliders', levels: [1, 5, 20, 100, 500, 2500], measure: { first: 'style', then: 'style-used' }, does: 'Make a slide style. After the first, count the ones other people used.', won: ['You made your first slide style.', 'Other people used {n} of your slide styles.'], climb: 'count', features: ['styles'] },
  { id: 'good-point', name: 'Good Point', part: 'Write and share', shape: 'round', icon: 'pen', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'point' }, does: 'Leave a comment that got an answer or led to a change.', climb: 'count', features: ['comments', 'mentions', 'page-comments'] },
  { id: 'voice-over', name: 'Voice Over', part: 'Write and share', shape: 'round', icon: 'video', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'voice-over' }, does: 'Record a voice walkthrough.', climb: 'count', features: ['walkthroughs'] },
  { id: 'room-for-others', name: 'Room for Others', part: 'Write and share', shape: 'round', icon: 'spaces', levels: [1, 5, 20, 100, 500, 2500], measure: { count: 'space-used' }, does: 'Open a space where at least 3 other people did work.', climb: 'count', features: ['workspaces', 'members'] },
  { id: 'open-door', name: 'Open Door', part: 'Write and share', shape: 'round', icon: 'out', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'opened-outside' }, does: 'Publish or share something that a person outside opened.', won: ['Something you shared was opened by a person outside.', '{n} things you shared were opened by people outside.'], climb: 'count', features: ['publications', 'guest-links'] },
  { id: 'carry-on', name: 'Carry On', part: 'Write and share', shape: 'round', icon: 'import', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'brought' }, does: 'Bring in a file or a page that was made somewhere else.', climb: 'count', features: ['import', 'files'] },
  { id: 'cornerstone', name: 'Cornerstone', part: 'Write and share', shape: 'round', icon: 'link', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'linked-to' }, does: 'Write something that work or pages by other people link to.', climb: 'count', features: ['documents', 'addresses'] },
  { id: 'guide-writer', name: 'Guide Writer', part: 'Write and share', shape: 'round', icon: 'book', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'guide-page' }, does: "Write a page of a program's guide.", climb: 'count', features: ['guide'] },
  { id: 'master-of-letters', name: 'Master of Letters', part: 'Write and share', shape: 'star', icon: 'quote', levels: [1], measure: { held: ['professor-of-letters'], gold: { part: 'Write and share', need: 3 } }, does: 'Professor of Letters, and gold on any 3 badges of Write and share.', won: 'You are a Professor of Letters, and you hold gold on three badges of Write and share.' },
  { id: 'good-neighbor', name: 'Good Neighbor', part: 'Write and share', shape: 'moment', icon: 'home', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'helped' }, does: 'Help in a space that is not yours, and have it kept.', climb: 'count' },
  { id: 'time-traveler', name: 'Time Traveler', part: 'Write and share', shape: 'moment', icon: 'copy', levels: [1], measure: { count: 'restored' }, does: 'Bring back an older version and keep it.', surprise: true, features: ['versions'] },
  { id: 'page-a-day', name: 'Page a Day', part: 'Write and share', shape: 'steady', icon: 'page', levels: [1, 2, 5, 10, 20, 40], measure: { record: 'page-a-day' }, does: 'Write this many pages every day, Monday to Friday.', climb: 'record' },
  { id: 'still-true', name: 'Still True', part: 'Write and share', shape: 'steady', icon: 'diagram', levels: [4, 13, 26, 52, 104, 208], measure: { record: 'true' }, does: 'Keep every diagram you own matching the real thing, for this many weeks in a row.', climb: 'record' },
  { id: 'good-teacher', name: 'Good Teacher', part: 'Write and share', shape: 'round', icon: 'bulb', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'taught' }, does: 'See a person pass the quiz of a program guide you wrote pages for.', climb: 'count' },
  { id: 'good-listener', name: 'Good Listener', part: 'Write and share', shape: 'round', icon: 'at', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'listened' }, does: 'Change or settle something of yours because of a comment from another person.', won: ['You changed or settled something of yours because of a comment from another person.', 'You changed or settled {n} things of yours because of comments from other people.'], climb: 'count' },
  { id: 'fresh-coat', name: 'Fresh Coat', part: 'Write and share', shape: 'round', icon: 'wrap', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'freshened' }, does: 'Bring a page up to date that nobody had touched for six months.', climb: 'count' },
  { id: 'full-palette', name: 'Full Palette', part: 'Write and share', shape: 'moment', icon: 'floor', levels: [1], measure: { holds: 'form', things: ['pages', 'diagram', 'deck', 'dashboard'] }, does: 'Make one of each: a page, a diagram, a deck, and a dashboard.' },
  // Track work.
  { id: 'work-professor', name: 'Work Professor', part: 'Track work', shape: 'seal', icon: 'list', levels: [1], measure: { count: 'part-done', thing: 'Track work' }, does: 'Read all {pages} pages of Track work and pass its quiz.' },
  { id: 'crossed-over', name: 'Crossed Over', part: 'Track work', shape: 'seal', icon: 'arrow', levels: [1], measure: { count: 'path-done', thing: 'jira' }, does: 'Finish the guide path "I come from Jira", with a question right on every page.' },
  { id: 'groundbreaker', name: 'Groundbreaker', part: 'Track work', shape: 'round', icon: 'hammer', levels: [1, 50, 500, 2500, 12500, 62500], measure: { count: 'made' }, does: 'Make a work item that then gets finished.', climb: 'count', features: ['items'] },
  { id: 'proof-positive', name: 'Proof Positive', part: 'Track work', shape: 'round', icon: 'check', levels: [1, 50, 500, 2500, 12500, 62500], measure: { count: 'proven' }, does: 'Finish an item you own, with proof.', climb: 'count', features: ['proof'] },
  { id: 'big-picture', name: 'Big Picture', part: 'Track work', shape: 'round', icon: 'layers', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'epic' }, does: 'Finish an epic: every part of it shipped.', climb: 'count', features: ['items'] },
  { id: 'good-ask', name: 'Good Ask', part: 'Track work', shape: 'round', icon: 'help', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'asked-well' }, does: 'Ask a question that got answered with no question back.', climb: 'count', features: ['questions', 'writing-rules'] },
  { id: 'second-look', name: 'Second Look', part: 'Track work', shape: 'round', icon: 'eye', levels: [1], measure: { count: 'sent-back' }, does: 'Send work back with a reason, and see it come back better.', features: ['approvals'] },
  { id: 'shared-lens', name: 'Shared Lens', part: 'Track work', shape: 'round', icon: 'filter', levels: [1, 10, 50, 250, 1250, 6250], measure: { first: 'view-saved', then: 'view-opened' }, does: 'Save a view or a search. After the first, count the ones other people used.', won: ['You saved your first view or search.', 'Other people used {n} of your views and searches.'], climb: 'count', features: ['queries', 'board-views'] },
  { id: 'shape-of-work', name: 'Shape of Work', part: 'Track work', shape: 'round', icon: 'board', levels: [1], measure: { count: 'kind-used' }, does: 'Make a type of work that 10 items now use.', features: ['kinds'] },
  { id: 'show-and-tell', name: 'Show and Tell', part: 'Track work', shape: 'round', icon: 'camera', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'shown' }, does: 'Show finished work in a showcase.', climb: 'count', features: ['showcases'] },
  { id: 'moving-day', name: 'Moving Day', part: 'Track work', shape: 'round', icon: 'arrow', levels: [1], measure: { count: 'moved-in' }, does: 'Move a whole board into Vantage from another tool.', features: ['work-imports', 'tracker-mirror'] },
  { id: 'master-of-work', name: 'Master of Work', part: 'Track work', shape: 'star', icon: 'check', levels: [1], measure: { held: ['work-professor'], gold: { part: 'Track work', need: 3 } }, does: 'Work Professor, and gold on any 3 badges of Track work.', won: 'You are a Work Professor, and you hold gold on three badges of Track work.' },
  { id: 'full-circle', name: 'Full Circle', part: 'Track work', shape: 'moment', icon: 'refresh', levels: [1], measure: { count: 'full-circle' }, does: 'Take one item through all seven stops, from Take in to Review.' },
  { id: 'second-wind', name: 'Second Wind', part: 'Track work', shape: 'moment', icon: 'play', levels: [1], measure: { count: 'second-wind' }, does: 'Finish an item that was set aside for 90 days or more.', surprise: true },
  { id: 'full-week', name: 'Full Week', part: 'Track work', shape: 'steady', icon: 'calendar', levels: [1, 3, 10, 20, 40, 80], measure: { record: 'full-week' }, does: 'Finish this many things with proof every day, Monday to Friday.', climb: 'record' },
  { id: 'on-the-rise', name: 'On the Rise', part: 'Track work', shape: 'steady', icon: 'chart', levels: [2, 4, 8], measure: { record: 'rise' }, does: 'Finish more than the week before, this many weeks in a row.' },
  { id: 'crew', name: 'Crew', part: 'Track work', shape: 'round', icon: 'program', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'crew' }, does: "Finish a part of another person's epic, and see the whole epic ship.", climb: 'count' },
  { id: 'wide-reach', name: 'Wide Reach', part: 'Track work', shape: 'round', icon: 'org', levels: [2, 5, 10], measure: { count: 'space' }, does: 'Finish things with proof in this many different spaces.' },
  { id: 'seen-it-before', name: 'Seen It Before', part: 'Track work', shape: 'round', icon: 'rows', levels: [1, 5, 20], measure: { count: 'repeat' }, does: 'Spot a repeat, and see it closed as one.' },
  { id: 'round-number', name: 'Round Number', part: 'Track work', shape: 'moment', icon: 'coin', levels: [1], measure: { count: 'round-number' }, does: 'Make the item whose number ends in 000, and see it finished.', surprise: true },
  // Plan and run a program.
  { id: 'roadmap-professor', name: 'Roadmap Professor', part: 'Plan and run a program', shape: 'seal', icon: 'path', levels: [1], measure: { count: 'part-done', thing: 'Plan and run a program' }, does: 'Read all {pages} pages of Plan and run a program and pass its quiz.', features: ['roadmaps'] },
  { id: 'program-ready', name: 'Program Ready', part: 'Plan and run a program', shape: 'seal', icon: 'program', levels: [1], measure: { count: 'path-done', thing: 'run' }, does: 'Finish the guide path "I run a program", with a question right on every page.' },
  { id: 'program-graduate', name: 'Program Graduate', part: 'Plan and run a program', shape: 'seal', icon: 'briefcase', levels: [1], measure: { count: 'program-guide' }, does: "Read a program's own guide and pass its quiz. Each program with a guide gets this badge by itself, in its own name.", features: ['guide'] },
  { id: 'plan-of-attack', name: 'Plan of Attack', part: 'Plan and run a program', shape: 'round', icon: 'target', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'plan-done' }, does: 'Take a plan from its start to its end.', climb: 'count', features: ['plans', 'work-list'] },
  { id: 'clear-path', name: 'Clear Path', part: 'Plan and run a program', shape: 'round', icon: 'tree', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'cleared' }, does: 'Say what must finish first, and see both finish in that order.', climb: 'count', features: ['map', 'work-list'] },
  { id: 'lift-off', name: 'Lift Off', part: 'Plan and run a program', shape: 'round', icon: 'send', levels: [1, 50, 500, 2500, 12500, 62500], measure: { count: 'sent' }, does: 'Send an agent to work, and see it finish with proof.', climb: 'count', features: ['starting', 'builders', 'runs'] },
  { id: 'air-traffic', name: 'Air Traffic', part: 'Plan and run a program', shape: 'round', icon: 'stack', levels: [2, 5, 10, 20, 40, 80], measure: { record: 'air' }, does: 'Have this many agents at work at one time, and every one finished with proof.', climb: 'record', features: ['starting', 'builders', 'runs'] },
  { id: 'long-view', name: 'Long View', part: 'Plan and run a program', shape: 'round', icon: 'timeline', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'long-view' }, does: 'Carry an epic on your roadmap from later, to now, to shipped.', climb: 'count', features: ['roadmaps', 'scopes'] },
  { id: 'straight-story', name: 'Straight Story', part: 'Plan and run a program', shape: 'round', icon: 'overview', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'told-story' }, does: 'Write how a program is doing.', climb: 'count', features: ['program-pages'] },
  { id: 'north-star', name: 'North Star', part: 'Plan and run a program', shape: 'round', icon: 'star', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'checked-in' }, does: 'Check in on a goal. Meeting it is never what counts.', climb: 'count', features: ['goals', 'goal-checkpoints'] },
  { id: 'good-hunch', name: 'Good Hunch', part: 'Plan and run a program', shape: 'round', icon: 'bulb', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'hunch' }, does: 'Act on an insight, and see that work finish.', climb: 'count', features: ['insights', 'analytics'] },
  { id: 'master-of-roadmaps', name: 'Master of Roadmaps', part: 'Plan and run a program', shape: 'star', icon: 'path', levels: [1], measure: { held: ['roadmap-professor'], gold: { part: 'Plan and run a program', need: 3 } }, does: 'Roadmap Professor, and gold on any 3 badges of Plan and run a program.', won: 'You are a Roadmap Professor, and you hold gold on three badges of Plan and run a program.' },
  { id: 'passed-the-torch', name: 'Passed the Torch', part: 'Plan and run a program', shape: 'moment', icon: 'fork', levels: [1], measure: { count: 'passed-on' }, does: 'Hand over a piece of work, and see its new owner finish it.', surprise: true },
  { id: 'steady-hand', name: 'Steady Hand', part: 'Plan and run a program', shape: 'steady', icon: 'timeline', levels: [2, 8, 26, 52, 104, 208], measure: { record: 'steady' }, does: 'Finish at least 5 things with proof each week, for this many weeks in a row.', climb: 'record' },
  { id: 'well-staffed', name: 'Well Staffed', part: 'Plan and run a program', shape: 'round', icon: 'bee', levels: [5, 10, 14], measure: { firsts: 'Meet your chief of staff' }, does: 'Earn this many of the 16 firsts in Meet your chief of staff.', features: ['chief-of-staff'] },
  { id: 'game-plan', name: 'Game Plan', part: 'Plan and run a program', shape: 'round', icon: 'target', levels: [5, 10, 14], measure: { firsts: 'Plan it and run it' }, does: 'Earn this many of the 16 firsts in Plan it and run it.', features: ['plans'] },
  // Service desk.
  { id: 'service-professor', name: 'Service Professor', part: 'Service desk', shape: 'seal', icon: 'desk', levels: [1], measure: { count: 'part-done', thing: 'Service desk' }, does: 'Read all {pages} pages of Service desk and pass its quiz.' },
  { id: 'service-ready', name: 'Service Ready', part: 'Service desk', shape: 'seal', icon: 'flag', levels: [1], measure: { count: 'path-done', thing: 'desk' }, does: 'Finish the guide path "I run a service desk", with a question right on every page.' },
  { id: 'good-idea', name: 'Good Idea', part: 'Service desk', shape: 'round', icon: 'bell', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'idea' }, does: 'Ask for something, and see it resolved.', climb: 'count' },
  { id: 'me-too', name: 'Me Too', part: 'Service desk', shape: 'round', icon: 'plus', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'joined-request' }, does: 'Join a request that another person made, in place of asking again.', climb: 'count', features: ['requests'] },
  { id: 'straight-answer', name: 'Straight Answer', part: 'Service desk', shape: 'round', icon: 'enter', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'answered-team' }, does: 'Answer a question that a team asked you about your own request.', climb: 'count', features: ['requests'] },
  { id: 'open-ear', name: 'Open Ear', part: 'Service desk', shape: 'round', icon: 'phone', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'answered-request' }, does: 'Take in a request and give the person who asked an answer.', climb: 'count', features: ['requests', 'desk-queue'] },
  { id: 'plain-words', name: 'Plain Words', part: 'Service desk', shape: 'round', icon: 'chat', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'wrote-to-asker' }, does: 'Write a public note to someone who asked, on this many different requests.', won: ['You wrote a public note to someone who asked.', 'You wrote public notes to the people who asked, on {n} different requests.'], climb: 'count', features: ['requests'] },
  { id: 'case-closed', name: 'Case Closed', part: 'Service desk', shape: 'round', icon: 'check', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'case-closed' }, does: 'Own a request for another person until it is resolved.', won: ['A request that you owned for another person was resolved.', '{n} requests that you owned for other people were resolved.'], climb: 'count', features: ['requests'] },
  { id: 'familiar-face', name: 'Familiar Face', part: 'Service desk', shape: 'round', icon: 'users', levels: [5, 25, 100], measure: { count: 'person-answered' }, does: 'Answer requests from this many different people.', features: ['requests'] },
  { id: 'all-trades', name: 'All Trades', part: 'Service desk', shape: 'round', icon: 'wrench', levels: [2, 4, 6], measure: { count: 'type-answered' }, does: 'Answer requests of this many different types.', features: ['requests'] },
  { id: 'right-door', name: 'Right Door', part: 'Service desk', shape: 'round', icon: 'arrow', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'sent-on' }, does: 'Send a request on to the team it belongs with, and see that team answer it.', climb: 'count', features: ['requests'] },
  { id: 'ask-to-done', name: 'Ask to Done', part: 'Service desk', shape: 'round', icon: 'path', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'ask-to-done' }, does: 'Accept a request, and see the work it became finish.', won: ['You accepted a request, and the work it became finished.', 'You accepted {n} requests whose work then finished.'], climb: 'count', features: ['requests'] },
  { id: 'good-hands', name: 'Good Hands', part: 'Service desk', shape: 'round', icon: 'phone', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'filed-for' }, does: 'Send a request for someone who called or stopped by, and see it resolved.', climb: 'count', features: ['requests'] },
  { id: 'written-once', name: 'Written Once', part: 'Service desk', shape: 'round', icon: 'book', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'help-page' }, does: "Write a page of a team's help, so people find the answer by themselves.", climb: 'count', features: ['requests'] },
  { id: 'helping-hand', name: 'Helping Hand', part: 'Service desk', shape: 'round', icon: 'briefcase', levels: [4, 8, 14], measure: { firsts: 'At the service desk' }, does: 'Earn this many of the 16 firsts in At the service desk.', features: ['requests'] },
  { id: 'made-right', name: 'Made Right', part: 'Service desk', shape: 'moment', icon: 'refresh', levels: [1], measure: { count: 'made-right' }, does: 'Resolve a request that came back to you because the first answer did not help.' },
  { id: 'always-open', name: 'Always Open', part: 'Service desk', shape: 'steady', icon: 'calendar', levels: [2, 8, 26, 52, 104, 208], measure: { record: 'desk-weeks' }, does: 'Answer a request each week, for this many weeks in a row.', climb: 'record' },
  { id: 'master-of-service', name: 'Master of Service', part: 'Service desk', shape: 'star', icon: 'desk', levels: [1], measure: { held: ['service-professor'], gold: { part: 'Service desk', need: 3 } }, does: 'Service Professor, and gold on any 3 badges of Service desk.', won: 'You are a Service Professor, and you hold gold on three badges of Service desk.' },
  // Decide.
  { id: 'professor-of-law', name: 'Professor of Law', part: 'Decide', shape: 'seal', icon: 'record', levels: [1], measure: { count: 'part-done', thing: 'Decide' }, does: 'Read all {pages} pages of Decide and pass its quiz.' },
  { id: 'on-the-record', name: 'On the Record', part: 'Decide', shape: 'round', icon: 'record', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'decided' }, does: 'Decide something, and have it written down as an accepted record.', climb: 'count', features: ['records'] },
  { id: 'gavel', name: 'Gavel', part: 'Decide', shape: 'round', icon: 'flag', levels: [1], measure: { count: 'settled' }, does: 'Settle two things that did not agree.', features: ['ruling'] },
  { id: 'rule-maker', name: 'Rule Maker', part: 'Decide', shape: 'round', icon: 'standard', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'rule' }, does: 'Write a rule that a space other than yours now follows.', climb: 'count', features: ['standards'] },
  { id: 'master-of-decisions', name: 'Master of Decisions', part: 'Decide', shape: 'star', icon: 'record', levels: [1], measure: { held: ['professor-of-law'], gold: { of: ['on-the-record', 'rule-maker'], need: 2 } }, does: 'Professor of Law, and gold on both On the Record and Rule Maker.', won: 'You are a Professor of Law, and you hold gold on both On the Record and Rule Maker.' },
  { id: 'changed-my-mind', name: 'Changed My Mind', part: 'Decide', shape: 'moment', icon: 'undo', levels: [1], measure: { count: 'changed-mind' }, does: 'Replace a decision of your own with a better one.', surprise: true, features: ['records'] },
  { id: 'made-real', name: 'Made Real', part: 'Decide', shape: 'round', icon: 'steer', levels: [1, 25, 150, 750, 3750, 18750], measure: { count: 'made-real' }, does: 'Decide something, and see the work that builds it finish with proof.', climb: 'count' },
  // Work with agents.
  { id: 'agent-professor', name: 'Agent Professor', part: 'Work with agents', shape: 'seal', icon: 'bee', levels: [1], measure: { count: 'part-done', thing: 'Work with agents' }, does: 'Read all {pages} pages of Work with agents and pass its quiz.', features: ['agent-sign-in'] },
  { id: 'hello-sprout', name: 'Hello, Sprout', part: 'Work with agents', shape: 'round', icon: 'chat', levels: [1, 25, 150, 750, 3750, 18750], measure: { first: 'sprout-asked', then: 'sprout-kept' }, does: 'Ask Sprout. After the first, count talks that ended in something you kept.', won: ['You asked Sprout for the first time.', '{n} of your talks with Sprout ended in something you kept.'], climb: 'count', features: ['sprout', 'sprout-pages'] },
  { id: 'made-to-fit', name: 'Made to Fit', part: 'Work with agents', shape: 'round', icon: 'pencil', levels: [3, 6, 10], measure: { firsts: 'Make it yours' }, does: 'Earn this many of the 12 firsts in Make it yours.', features: ['your-sprout', 'voice', 'instructions'] },
  { id: 'out-and-about', name: 'Out and About', part: 'Work with agents', shape: 'round', icon: 'mail', levels: [1, 3, 4], measure: { firsts: ['outlook-sidekick', 'word-for-word', 'it-all-adds-up', 'next-slide'] }, does: 'Use Sprout in this many of Outlook, Word, Excel, and PowerPoint.', won: ['You used Sprout inside one of Outlook, Word, Excel, or PowerPoint.', 'You used Sprout inside {n} of Outlook, Word, Excel, and PowerPoint.'], features: ['sprout-office'] },
  { id: 'right-hand', name: 'Right Hand', part: 'Work with agents', shape: 'round', icon: 'users', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'handed-out' }, does: 'Finish an epic that your chief of staff handed out.', climb: 'count', features: ['chief-of-staff', 'delegations'] },
  { id: 'clockwork', name: 'Clockwork', part: 'Work with agents', shape: 'round', icon: 'refresh', levels: [1, 50, 500, 2500, 12500, 62500], measure: { first: 'job-set-up', then: 'job-ran' }, does: 'Set up a job, then count its clean runs.', won: ['You set up your first job.', 'A job of yours ran clean {n} times.'], climb: 'count', features: ['routines', 'jobs', 'nightly-review'] },
  { id: 'smooth-road', name: 'Smooth Road', part: 'Work with agents', shape: 'round', icon: 'eraser', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'smoothed' }, does: 'Name something that slows people down, and see it fixed.', climb: 'count', features: ['friction'] },
  { id: 'master-of-agents', name: 'Master of Agents', part: 'Work with agents', shape: 'star', icon: 'bee', levels: [1], measure: { held: ['agent-professor'], gold: { part: 'Work with agents', need: 3 } }, does: 'Agent Professor, and gold on any 3 badges of Work with agents.', won: 'You are an Agent Professor, and you hold gold on three badges of Work with agents.' },
  { id: 'team-coach', name: 'Team Coach', part: 'Work with agents', shape: 'round', icon: 'brain', levels: [1, 3, 8], measure: { count: 'coached' }, does: "Write instructions that other people's agents now follow." },
  { id: 'night-shift', name: 'Night Shift', part: 'Work with agents', shape: 'round', icon: 'clock', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'night' }, does: 'An agent finishes your work, with proof, while you are off. You handed it out at least an hour before your day ended, and did nothing here from then until it was done.', won: ['An agent finished your work, with proof, while you were off.', 'Agents finished {n} things of yours, with proof, while you were off.'], climb: 'count' },
  { id: 'sweet-dreams', name: 'Sweet Dreams', part: 'Work with agents', shape: 'round', icon: 'stack', levels: [2, 5, 10, 20, 40, 80], measure: { record: 'best-night' }, does: 'Your best night: this many things finished, by the same rule, before your next day began.', won: ['In one night, {n} things of yours were finished before your next day began.', 'In one night, {n} things of yours were finished before your next day began.'], climb: 'record' },
  // Your account.
  { id: 'key-professor', name: 'Key Professor', part: 'Your account', shape: 'seal', icon: 'key', levels: [1], measure: { count: 'part-done', thing: 'Your account' }, does: 'Read all {pages} pages of Your account and pass its quiz.' },
  { id: 'old-friend', name: 'Old Friend', part: 'Your account', shape: 'moment', icon: 'clock', levels: [1, 3, 5], measure: { record: 'years' }, does: 'Years since you first signed in.', won: ['One year since you first signed in.', '{n} years since you first signed in.'] },
  // For admins.
  { id: 'house-professor', name: 'House Professor', part: 'For admins', shape: 'seal', icon: 'gear', levels: [1], measure: { count: 'part-done', thing: 'For admins' }, does: 'Read all {pages} pages of For admins and pass its quiz. Anyone may.' },
  { id: 'welcome-party', name: 'Welcome Party', part: 'For admins', shape: 'round', icon: 'users', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'welcomed' }, does: 'Bring in a person who then does something real here.', won: ['You brought in a person who then did something real here.', 'You brought in {n} people who then did something real here.'], climb: 'count', features: ['people', 'members'] },
  { id: 'bridge-builder', name: 'Bridge Builder', part: 'For admins', shape: 'round', icon: 'flow', levels: [1, 3, 6], measure: { count: 'connected' }, does: 'Connect another system, and have it run clean.', features: ['connectors', 'mappings', 'catalog-feed', 'event-feed', 'search-index', 'push'] },
  { id: 'living-picture', name: 'Living Picture', part: 'For admins', shape: 'round', icon: 'diagram', levels: [1, 10, 50, 250, 1250, 6250], measure: { count: 'bound' }, does: 'Tie a diagram to the real thing, and fix it when the real thing moved.', climb: 'count', features: ['drift', 'mappings'] },
  { id: 'set-the-table', name: 'Set the Table', part: 'For admins', shape: 'round', icon: 'home', levels: [1], measure: { holds: 'house', things: ['people', 'look', 'sprout'] }, does: 'Set up the hub: its people, its look, and its Sprout.', features: ['organization', 'hub-settings', 'sprout-admin'] },
  { id: 'master-of-the-house', name: 'Master of the House', part: 'For admins', shape: 'star', icon: 'home', levels: [1], measure: { held: ['house-professor'], gold: { part: 'For admins', need: 2 } }, does: 'House Professor, and gold on any 2 badges of For admins.', won: 'You are a House Professor, and you hold gold on two badges of For admins.' },
  // Across everything.
  { id: 'collector', name: 'Collector', part: 'Across everything', shape: 'about', icon: 'stack', levels: [10, 75, 150], measure: { about: 'held' }, does: 'Hold this many different badges, in any metal. Firsts count.', features: ['badges'] },
  { id: 'silversmith', name: 'Silversmith', part: 'Across everything', shape: 'about', icon: 'layers', levels: [10, 25, 50], measure: { about: 'silver' }, does: 'Reach silver or better in this many different badges.' },
  { id: 'goldsmith', name: 'Goldsmith', part: 'Across everything', shape: 'about', icon: 'star', levels: [10, 25, 50], measure: { about: 'gold' }, does: 'Reach gold in this many different badges.' },
  { id: 'encore', name: 'Encore', part: 'Across everything', shape: 'about', icon: 'refresh', levels: [1, 2, 5], measure: { about: 'presses' }, does: 'Press prestige this many times, all your badges together.', features: ['badges'], won: ['You pressed prestige for the first time.', 'You pressed prestige {n} times, all your badges together.'] },
  { id: 'triple-crown', name: 'Triple Crown', part: 'Across everything', shape: 'about', icon: 'target', levels: [1], measure: { about: 'third-star' }, does: 'Earn the third star on any one badge.' },
];

/** Features no badge and no first covers, each with its reason. */
export const NO_BADGE: Readonly<Record<string, string>> = {
  icons: 'Part of drawing. Mapmaker covers it.',
  'page-templates': 'Part of writing. First Draft covers it.',
  whiteboards: 'A count would pay for clutter. A note made work counts for Groundbreaker.',
  viewer: 'Reading is not an act to reward.',
  bundles: 'A plain tool.',
  exceptions: 'A badge must never pay for a way around a rule.',
  proving: 'Made-up work. Nothing in it counts.',
  'module-apps': 'Each app would bring its own.',
  'kept-conversations': 'Private oversight work.',
  'connector-pool': 'Runs by itself.',
  secrets: 'Security work. No reason to do it more.',
  areas: 'Shows that closed work exists.',
  agents: 'A page to look at. Agent Professor covers it.',
  'control-room': 'A page to look at.',
  'hub-pulse': 'A thing to look at.',
  'view-as': 'Looking at a person must never pay.',
  retention: 'Runs by itself.',
  'ai-limits': 'Money. Never a score.',
  health: 'Duty work. A badge would pay for trouble.',
  'admin-desk': 'Duty work. A count of reports would pay for trouble.',
  audit: 'A page to look at.',
  'sign-in': 'Everyone does it.',
  rules: 'Runs by itself. The hub does the act, so nobody earns it.',
  claims: 'Agents write the reasons, and a count of them would pay for weak ones.',
  'sprout-beside': 'Another door to the same chats. Hello, Sprout covers it.',
  'desk-roster': 'A list of who works a desk. Naming someone is not an act to reward.',
  'desk-playbook': 'How a desk works. A badge would pay for changing it.',
  'desk-customers': 'What each customer waits for. A badge would pay for reading a list.',
  'desk-numbers': 'How a desk is doing. A badge would pay for looking at numbers.',
  'desk-team': 'Who is there and what each has. A badge would pay for giving work away.',
  filing: 'A rule a space sets. The agent keeps it, so nobody earns it.',
};
