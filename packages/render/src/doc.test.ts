import { expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { renderDoc } from './doc.ts';
import { promptFence } from './doc-prompt.ts';
import { promptBlanks, promptParts, promptText } from './prompt-blanks.ts';
import { docDiagnostics } from './doc-pages.ts';
import { MapAssetSource, type AssetSource } from './hrefs.ts';
import { bundleOf } from './bundle.ts';

/** What the page checks find wrong; coverage notes are tested on their own. */
const problems = (model: Parameters<typeof docDiagnostics>[0], assets: AssetSource) => docDiagnostics(model, { assets }).filter((d) => d.severity !== 'info' && d.code !== 'doc-elsewhere');

const YAML = `title: Shop
nodes:
  - name: Web App
  - name: Orders API
relations:
  - { from: web-app, to: orders-api, label: calls, tags: [requests] }
views:
  - id: requests
    title: Requests
    include: { tags: [requests] }
  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
    beside: requests
  - id: notes
    kind: doc
    title: Notes
    text: "## Start {#start}\\n\\nSee [[web-app]]."
`;

const files = (guide: string): MapAssetSource => new MapAssetSource({ 'pages/guide.md': new TextEncoder().encode(guide) });

test('a page or a description runs no raw HTML and no script link', () => {
  const p = renderDoc('guide', '<script>alert(1)</script>\n\n[x](javascript:alert(1)) <img src=x onerror=alert(1)>\n\n![p](pages/secret.png)\n');
  expect(p.html).not.toContain('<script');
  expect(p.html).not.toContain('<img');
  expect(p.html).not.toContain('href="javascript');
  // A thing a page embeds is named by its address, and neither the address nor the caption writes markup.
  const live = renderDoc('guide', '![<b>Prices</b>](embed:SW-12)\n\n![](<embed:?title: " onload=x>)\n');
  expect(live.embeds).toEqual(['SW-12', '?title: " onload=x']);
  expect(live.html).toContain('data-embed="SW-12"');
  expect(live.html).not.toMatch(/<b>|" onload/);
  expect(p.html).toContain('&lt;script&gt;');
  const model = loadModelFromText(`description: "**Two hosts.** See [[web-app]]. <script>x</script>"\n${YAML}`).model!;
  const b = bundleOf(model, [], { embedFonts: false }) as { descriptionHtml?: string };
  expect(b.descriptionHtml).toContain('<strong>Two hosts.</strong>');
  expect(b.descriptionHtml).not.toContain('<script>');
});

test('a page that points at nothing, has two sources, or sits in a diagram is told so', () => {
  const model = loadModelFromText(YAML).model!;
  expect(problems(model, files('The [[web-app]] in [the view](view:requests) and [start](view:notes#start).'))).toEqual([]);
  const bad = problems(model, files('[[gone]] ![x](view:nope) [y](view:notes#missing) [z](view:requests/ghost) ![d](view:notes)'));
  expect(bad.map((d) => d.severity)).toEqual(['error']);
  for (const word of ['box gone', 'view nope as a figure', 'heading missing of notes', 'box ghost in view requests', 'view notes as a figure']) expect(bad[0]!.message).toContain(word);
  const d = loadModelFromText(YAML.replace('file: pages/guide.md', 'text: hi\n    file: pages/guide.md').replace('beside: requests', 'beside: notes')).diagnostics.map((x) => x.code);
  expect(d).toContain('doc-source');
  expect(d).toContain('unknown-view');
  // One page is one document (VAN-3110): a page in a diagram, or a second page, is told to move.
  const codes = (yaml: string, md: string): string[] => docDiagnostics(loadModelFromText(yaml).model!, { assets: files(md) }).filter((x) => x.severity === 'warning').map((x) => x.code);
  const alone = 'title: Guide\nviews:\n  - { id: guide, kind: doc, title: Guide, file: pages/guide.md }\n';
  expect(codes(YAML, 'The [[web-app]] answers.')).toContain('doc-elsewhere');
  expect(codes(alone, 'Our strategy, in words.')).not.toContain('doc-elsewhere');
  expect(codes(`${alone}  - { id: more, kind: doc, title: More, text: More. }\n`, 'Our strategy, in words.')).toContain('doc-many');
  expect(codes(alone, 'Our strategy, in words.')).not.toContain('doc-many');
});

test('a prompt hides no words from the reader who sends it: unseen characters go from what is drawn, and a save that holds them is refused', () => {
  const unseen = '\u200B\u202E\u{E0041}';
  const page = renderDoc('guide', `\`\`\`prompt Find what is slow\nWhy is **checkout** <b>slow</b>?${unseen}\n\nName each step.\n\`\`\`\n`);
  expect(page.prompts).toEqual([{ title: 'Find what is slow', words: 'Why is **checkout** <b>slow</b>?\n\nName each step.', hidden: true }]);
  expect(page.html).toContain('<div class="v-prompt-w">Why is **checkout** &lt;b&gt;slow&lt;/b&gt;?\n\nName each step.</div>');
  // Letters that join and an emoji's own parts are seen, so they stay.
  const seen = 'می\u200Cخواهم 👩\u200D🔧 ❤\uFE0F 注文';
  expect(renderDoc('guide', `\`\`\`prompt\n${seen}\n\`\`\``).prompts).toEqual([{ words: seen, hidden: false }]);
  const model = loadModelFromText(YAML).model!;
  const codes = (md: string): string[] => problems(model, files(md)).map((d) => d.code);
  expect(codes(`\`\`\`prompt\nWhy?${unseen}\n\`\`\``)).toEqual(['doc-prompt-hidden']);
  expect(codes('```prompt Nothing\n\n```')).toEqual(['doc-prompt-size']);
  expect(codes('```prompt\nWhy is checkout slow?\n```')).toEqual([]);
  // What a message copies as a prompt reads back as the same words, fences and all.
  const words = 'Run this:\n````md\n```sh\nls\n```\n````';
  expect(renderDoc('guide', promptFence(words)).prompts[0]?.words).toBe(words);
});

test('a blank in a prompt is asked for once and filled in everywhere, and braces that are not a blank go as they were written', () => {
  const words = 'Look at {{Person}} for {{ time_span : last week | last month }}. Ask {{person: person}} about {{Project: its number}}. See {{Build: Orrery:sw_pipeline in  Project}} and {{Site: orrery: site}}, orrery {{How: orrery says}}.';
  const parts = promptParts(words);
  expect(promptBlanks(parts)).toEqual([
    { key: 'person', name: 'Person', asks: 'person', choices: [] },
    { key: 'time span', name: 'Time span', asks: 'choice', choices: ['last week', 'last month'] },
    { key: 'project', name: 'Project', asks: 'words', choices: [], hint: 'Its number' },
    { key: 'build', name: 'Build', asks: 'thing', choices: [], kind: 'sw_pipeline', within: 'project' },
    { key: 'site', name: 'Site', asks: 'thing', choices: [], kind: 'site' },
    { key: 'how', name: 'How', asks: 'words', choices: [], hint: 'Orrery says' },
  ]);
  // What a reader types is never read for blanks of its own.
  expect(promptText(parts, (b) => (b.key === 'person' ? '{{Project}}' : b.name))).toBe('Look at {{Project}} for Time span. Ask {{Project}} about Project. See Build and Site, orrery How.');
  for (const plain of ['image: {{ .Values.image }}', '{{}} {{1}} {{a\nb}}', '{ {Person} }']) expect(promptParts(plain)).toEqual([{ text: plain }]);
  expect(promptParts('Write \\{{Person}} here')).toEqual([{ text: 'Write {{Person}} here' }]);
  // A sent message that holds one copies as those words, never as a blank.
  const sent = 'Fill {{Person}} and \\{{Person}} in';
  expect(promptParts(renderDoc('guide', promptFence(sent)).prompts[0]!.words)).toEqual([{ text: sent }]);
  expect(renderDoc('guide', '```prompt\nAsk {{Person: "><b>}}\n```').html).toContain('Ask <span class="v-blank" data-blank="{{Person: &quot;&gt;&lt;b&gt;}}">Person</span></div>');
});
