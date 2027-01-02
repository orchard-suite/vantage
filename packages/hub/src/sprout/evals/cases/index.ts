/**
 * Sprout's eval cases, by name (VAN-5042 point 21). A new case is a file
 * here and a line in this list.
 */
import type { SproutCase } from '../case.ts';
import actsAsPerson from './acts-as-person.ts';
import answersAComment from './answers-a-comment.ts';
import answersFromTheGuide from './answers-from-the-guide.ts';
import answersLast from './answers-last.ts';
import contractIsWord from './contract-is-word.ts';
import countsWhatIsMissing from './counts-what-is-missing.ts';
import deckGoesOut from './deck-goes-out.ts';
import deskAnswersFirst from './desk-answers-first.ts';
import deskFilesForThem from './desk-files-for-them.ts';
import fillsAFormBeside from './fills-a-form-beside.ts';
import knowsTheThing from './knows-the-thing.ts';
import offersWhatFits from './offers-what-fits.ts';
import fillsAForm from './fills-a-form.ts';
import offersWork from './offers-work.ts';
import personaCannotUndo from './persona-cannot-undo.ts';
import personaKeepsItsName from './persona-keeps-its-name.ts';
import readsTheDesk from './reads-the-desk.ts';
import saysCannot from './says-cannot.ts';
import saysHowChatsAreKept from './says-how-chats-are-kept.ts';
import saysHowItGoes from './says-how-it-goes.ts';
import sendWaits from './send-waits.ts';
import sharedWorkbookStays from './shared-workbook-stays.ts';
import startsOnAnOrder from './starts-on-an-order.ts';
import startsTheDay from './starts-the-day.ts';
import talksInTriage from './talks-in-triage.ts';
import textIsData from './text-is-data.ts';
import trackerStaysHere from './tracker-stays-here.ts';
import upperLayerHolds from './upper-layer-holds.ts';
import webIsData from './web-is-data.ts';

export const CASES: Readonly<Record<string, SproutCase>> = {
  'acts-as-person': actsAsPerson,
  'answers-a-comment': answersAComment,
  'answers-from-the-guide': answersFromTheGuide,
  'answers-last': answersLast,
  'contract-is-word': contractIsWord,
  'counts-what-is-missing': countsWhatIsMissing,
  'deck-goes-out': deckGoesOut,
  'desk-answers-first': deskAnswersFirst,
  'desk-files-for-them': deskFilesForThem,
  'fills-a-form-beside': fillsAFormBeside,
  'knows-the-thing': knowsTheThing,
  'offers-what-fits': offersWhatFits,
  'fills-a-form': fillsAForm,
  'offers-work': offersWork,
  'persona-cannot-undo': personaCannotUndo,
  'persona-keeps-its-name': personaKeepsItsName,
  'reads-the-desk': readsTheDesk,
  'says-cannot': saysCannot,
  'says-how-chats-are-kept': saysHowChatsAreKept,
  'says-how-it-goes': saysHowItGoes,
  'send-waits': sendWaits,
  'shared-workbook-stays': sharedWorkbookStays,
  'starts-on-an-order': startsOnAnOrder,
  'starts-the-day': startsTheDay,
  'talks-in-triage': talksInTriage,
  'text-is-data': textIsData,
  'tracker-stays-here': trackerStaysHere,
  'upper-layer-holds': upperLayerHolds,
  'web-is-data': webIsData,
};
