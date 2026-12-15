import { expect, test } from 'bun:test';
import { glossaryProblems, normalTerm, parseGlossary, stewardAddress, termKey, termKeysIn, termMatches } from './glossary.ts';

const PAGE = `# Estimating words

A lead paragraph about the page.

## Cost Plus {#cost-plus}

A price built from the job's cost and a fixed markup.

It is set per job.

- **Other names:** CP, cost-plus pricing
- **Steward:** Ada Example (ada@example.com)
- **Source:** SHOP-2001

## Burden Rate

Status: not yet defined
Other names: burden; overhead rate

Known so far: it covers benefits and payroll tax.

\`\`\`
## Not a term
Steward: nobody
\`\`\`

### Worked example

A section under the term.

## Cost Plus
`;

const terms = parseGlossary(PAGE);

test('a glossary page parses into terms, definitions, and fields, and the check names a word two terms answer to and a term that says nothing', () => {
  // each ## heading is a term with its anchor
  {
    expect(terms.map((t) => [t.id, t.name])).toEqual([
      ['cost-plus', 'Cost Plus'],
      ['burden-rate', 'Burden Rate'],
      ['cost-plus-2', 'Cost Plus'],
    ]);
  }
  // prose is the definition and field lines are fields, bold or plain
  {
    const t = terms[0]!;
    expect(t.definition).toBe("A price built from the job's cost and a fixed markup.\n\nIt is set per job.");
    expect(t.aliases).toEqual(['CP', 'cost-plus pricing']);
    expect(t.steward).toBe('Ada Example (ada@example.com)');
    expect(t.source).toBe('SHOP-2001');
    expect(t.defined).toBe(true);
    expect(t.line).toBe(5);
  }
  // a status that says not yet defined keeps what is known, and code blocks and deeper headings stay prose
  {
    const t = terms[1]!;
    expect(t.defined).toBe(false);
    expect(t.status).toBe('not yet defined');
    expect(t.aliases).toEqual(['burden', 'overhead rate']);
    expect(t.definition).toContain('Known so far');
    expect(t.definition).toContain('## Not a term');
    expect(t.definition).toContain('### Worked example');
    expect(t.steward).toBeUndefined();
  }
  // the check names two terms one word answers to, and a term that says nothing
  {
    expect(glossaryProblems(terms).map((p) => p.code)).toEqual(['glossary-duplicate', 'glossary-empty']);
  }
  // reads both link forms, once each
  {
    expect(termKeysIn('[[term:Cost Plus]] and [[term:cost-plus|ours]] and [rate](term:Burden%20Rate)', '[[term:CP]]')).toEqual(['term:cost-plus', 'term:burden-rate', 'term:cp']);
  }
});

test('a word matches a term by name, another name, or id, ignoring case, dashes, and accents', () => {
  // case, dashes, and accents are ignored
  {
    expect(normalTerm('Cost-Plus  Pricing')).toBe('cost plus pricing');
    expect(normalTerm('Café')).toBe('cafe');
    expect(termKey('Cost Plus')).toBe('term:cost-plus');
  }
  // a word matches a name, another name, or the id
  {
    const t = { id: 'cost-plus', name: 'Cost Plus', aliases: ['CP'] };
    expect(termMatches(t, 'cp')).toBe(true);
    expect(termMatches(t, 'cost-plus')).toBe(true);
    expect(termMatches(t, 'cost')).toBe(false);
  }
  // a steward's address is read from their words
  {
    expect(stewardAddress('Ada Example (Ada@Example.com)')).toBe('ada@example.com');
    expect(stewardAddress('Ada Example')).toBeUndefined();
  }
});

