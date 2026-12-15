/** One agent's MCP door into a hub, timing each call: the way a bench sends what an agent sends. */
export class Door {
  private id = 0;
  constructor(
    private readonly hub: string,
    private readonly token: string,
    private readonly run: string,
  ) {}

  async call(name: string, args: unknown): Promise<{ text: string; ms: number; error: boolean }> {
    const t0 = performance.now();
    const res = await fetch(`${this.hub}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-vantage-run': this.run }, body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method: 'tools/call', params: { name, arguments: args } }) });
    const raw = await res.text();
    const ms = performance.now() - t0;
    const json = raw.trimStart().startsWith('{') ? raw : (raw.split('\n').find((l) => l.startsWith('data:')) ?? '').slice(5);
    const r = JSON.parse(json) as { result?: { content: { text?: string }[]; isError?: boolean }; error?: { message: string } };
    return { text: r.result ? r.result.content.map((c) => c.text ?? '').join('\n') : (r.error?.message ?? raw), ms, error: !r.result || r.result.isError === true };
  }
}
