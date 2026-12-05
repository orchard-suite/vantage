import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ApiOp } from '../../../hub/src/web/api-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { ApiView, matching } from './api.tsx';

withDom();

const ROLE = { label: 'Author', hint: 'Can change the workspace', fam: 'emerald' };
const op = (id: string, method: ApiOp['method'], path: string, summary: string): ApiOp => ({ id, method, fam: 'blue', path, summary, role: ROLE, words: `${method} ${path} ${summary} author`.toLowerCase(), fields: [{ title: 'Answers', rows: [['200', 'ok']] }] });

const VIEW: ViewOf<'api'> = {
  kind: 'api',
  base: 'http://hub.test/api/v1',
  doc: 'http://hub.test/api/v1/openapi.json',
  version: '1',
  count: 3,
  groups: [
    { tag: 'documents', title: 'Diagrams', blurb: 'Create and read diagrams.', ops: [op('get-documents', 'get', '/workspaces/:workspace/documents', 'List diagrams'), op('put-documents-doc', 'put', '/documents/:doc', 'Save a diagram')] },
    { tag: 'admin', title: 'Admin', blurb: '', ops: [op('get-admin-users', 'get', '/admin/users', 'List users')] },
  ],
};

describe('the API reference', () => {
  test('draws each route with its parameters picked out and the document one copy away', () => {
    const c = drawIn(<ApiView view={VIEW} />).container;
    expect(c.querySelectorAll('.api-op')).toHaveLength(3);
    expect(c.querySelector('#get-documents .api-var')?.textContent).toBe('{workspace}');
    expect(c.querySelector('[aria-label="Copy the openapi document"]')).not.toBeNull();
    expect(c.querySelector('.api-ver')?.textContent).toBe('API version 1 · 3 endpoints');
  });

  test('a filter keeps the routes holding every word, folds empty groups, and says when none match', () => {
    const c = drawIn(<ApiView view={VIEW} />).container;
    const q = c.querySelector<HTMLInputElement>('input[type=search]')!;
    fireEvent.change(q, { target: { value: 'save' } });
    expect([...c.querySelectorAll('.api-op')].map((o) => o.id)).toEqual(['put-documents-doc']);
    expect(c.querySelector<HTMLElement>('#api-admin')?.hidden).toBe(true);
    expect(c.querySelector('.api-toc a[href="#api-documents"] .n')?.textContent).toBe('1');
    fireEvent.change(q, { target: { value: 'nothing here' } });
    expect(c.querySelector<HTMLElement>('.none-here')?.hidden).toBe(false);
  });

  test('a route reached by its anchor opens', () => {
    location.hash = '#get-admin-users';
    const c = drawIn(<ApiView view={VIEW} />).container;
    expect(c.querySelector<HTMLDetailsElement>('#get-admin-users')?.open).toBe(true);
    expect(c.querySelector<HTMLDetailsElement>('#get-documents')?.open).toBe(false);
    location.hash = '';
  });

  test('every word must match, in any order', () => {
    expect(matching(VIEW.groups[0]!.ops, 'DIAGRAMS list').map((o) => o.id)).toEqual(['get-documents']);
  });
});
