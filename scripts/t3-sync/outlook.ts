/**
 * Where chat interfaces are going, as the sync report says it: a short read
 * of the field beside T3 Code, so an idea is weighed against where people's
 * tools are headed and not only against one app. Written 2026-12-09; rewrite
 * it when the field moves, with its sources.
 */

export const OUTLOOK_WRITTEN = '2026-12-09';

export const OUTLOOK = [
  '## Where chat interfaces are going',
  '',
  `Read on ${OUTLOOK_WRITTEN}. Rewrite it in \`scripts/t3-sync/outlook.ts\` when the field moves.`,
  '',
  '- **The answer is a control, not only words.** MCP Apps became an official part of MCP in January 2026: a tool returns a form, a chart, or a dashboard, and the chat draws it in place. ChatGPT, Claude, Goose, and VS Code draw them. Sprout\'s tools return text today; a tool that returns a picture or a form is the next step this points to.',
  '- **The agent lives where the work is.** The writing on agent interfaces agrees that the chat box stays a way in, but the agent moves into the tool a person already uses, beside the thing they look at. This is Sprout\'s dock: one conversation beside every page, that reads the page and acts on it.',
  '- **The interface is made for the task.** Generative UI has the agent pick and fill the controls a task needs at the moment it needs them, in place of a fixed screen. Shared protocols for it (AG-UI, A2UI) are young; watch them before building one of our own.',
  '- **Trust is shown, not claimed.** Every source puts what the agent did, and the person\'s power to stop or undo it, at the center. Sprout\'s work log, its Send card, and its acts that move only what the person sees hold to this.',
  '',
  'Sources:',
  '',
  '- [MCP Apps: interactive UIs become an official part of MCP](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/), the MCP blog, 2026-01-26',
  '- [MCP Apps in ChatGPT](https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt), OpenAI',
  '- [MCP Apps](https://www.thoughtworks.com/de-de/radar/platforms/mcp-apps), the Thoughtworks Technology Radar',
  '- [7 AI agent interface architectures beyond the chatbot](https://www.aiacceleratorinstitute.com/nobody-wants-another-chatbot-7-interface-architectures-worth-building/), AI Accelerator Institute',
].join('\n');
