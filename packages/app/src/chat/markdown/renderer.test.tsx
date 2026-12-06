// upstream: t3code apps/web/src/components/chat/markdownRenderer.test.tsx@67bcb9f534a8b47e70216b15a085c615296f94b3
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "bun:test";

import { createMarkdownRenderer } from "./renderer.ts";

// Visible in the markup, so every URL attribute must pass through it.
const urlTransform = (url: string) => `${url}#seen`;

describe("createMarkdownRenderer", () => {
  const renderer = createMarkdownRenderer({
    markdown: { breaks: false, math: false },
    components: {},
    urlTransform,
  });
  const render = (text: string) => renderer.element(renderer.parse(text));
  const renderAndRemember = (text: string) => {
    const entry = renderer.parse(text);
    renderer.remember(text, entry);
    return renderer.element(entry);
  };

  it("passes every URL attribute through the transform", () => {
    // HTML written in an answer is text here, so it has no URL attribute to pass.
    const html = renderToStaticMarkup(
      render('![shot](./shot.png) and [a link](https://example.com "t")'),
    );
    expect(html).toContain('src="./shot.png#seen"');
    expect(html).toContain('href="https://example.com#seen"');
  });

  it("reuses a remembered message's element", () => {
    const element = renderAndRemember("# Title\n\nText with `code` and **bold**.");
    expect(render("# Title\n\nText with `code` and **bold**.")).toBe(element);
  });
});
