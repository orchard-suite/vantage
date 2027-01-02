/**
 * What a hard delete leaves of an event (VAN-3006): every value a person
 * wrote goes, and what the history needs to keep its order and fold stays.
 */
import { ERASED, type EventData } from './state.ts';

/** An event with what it said blanked: types, states, who, and when stay. */
export function blank(d: EventData): EventData {
  switch (d.type) {
    case 'created': {
      const { imported: _imported, ...rest } = d;
      return { ...rest, title: ERASED, labels: {}, ref: null, revision: null, bodyId: null };
    }
    case 'mirrored': {
      const { bodyId: _bodyId, ...rest } = d;
      return { ...rest, ...(d.title !== undefined ? { title: ERASED } : {}), ...(d.labels ? { labels: {} } : {}) };
    }
    case 'changed':
      return { type: 'changed', ...(d.title !== undefined ? { title: ERASED } : {}), ...(d.labels ? { labels: Object.fromEntries(Object.keys(d.labels).map((k) => [k, null])) } : {}) };
    case 'moved': {
      const { note: _note, revision: _revision, open: _open, ...rest } = d;
      return rest;
    }
    case 'noted':
      return { type: 'noted', text: '' };
    case 'note-edited':
      return { type: 'note-edited', note: d.note, text: '', was: '', ...(d.names ? { names: d.names } : {}) };
    case 'rated':
      return { type: 'rated', asked: d.asked, stars: d.stars };
    case 'note-settled':
      return { ...d, outcome: '' };
    case 'note-retracted': {
      const { reason: _reason, ...rest } = d;
      return rest;
    }
    case 'rechecked':
    case 'stood': {
      const { note: _note, ...rest } = d;
      return rest;
    }
    case 'ticked':
      return { type: 'ticked', text: ERASED, evidence: { note: ERASED } };
    case 'unticked':
      return { type: 'unticked', text: ERASED };
    case 'discarded':
    case 'restored':
      return { ...d, note: '' };
    case 'tracked':
      return { ...d, changes: d.changes.map((c) => ({ field: c.field })) };
    case 'relabeled':
      return { ...d, labels: Object.fromEntries(Object.keys(d.labels).map((k) => [k, null])) };
    case 'aligned':
      return { type: 'aligned', verdict: d.verdict, brief: '', ...(d.line ? { line: { ...d.line, quote: ERASED } } : {}) };
    case 'measured':
      return { type: 'measured', value: 0 };
    case 'attested':
      return { type: 'attested', points: 0, note: '' };
    case 'confidence':
      return { type: 'confidence', level: d.level };
    case 'attached': {
      const { caption: _caption, shot: _shot, ...rest } = d;
      return { ...rest, name: ERASED };
    }
    case 'masked':
      return { ...d, ...(d.file !== undefined ? { file: ERASED } : {}) };
    case 'withheld':
      return { ...d, file: ERASED };
    case 'detached':
      return { ...d, name: ERASED, note: '' };
    case 'ran':
      return { type: 'ran', run: { summary: '', proof: [] } };
    case 'run-ended': {
      const { summary: _summary, evidence: _evidence, ...rest } = d;
      return rest;
    }
    case 'run-stepped':
      return { ...d, step: ERASED };
    case 'checkpoint':
      return { ...d, fields: Object.fromEntries(Object.keys(d.fields).map((k) => [k, ERASED])) };
    case 'timed': {
      const { note: _note, ...rest } = d;
      return rest;
    }
    default:
      return d;
  }
}
