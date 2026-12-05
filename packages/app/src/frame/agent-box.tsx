/**
 * What the panel's "Connect an agent" fold opens to: each way this hub offers
 * to connect an assistant, a command to copy, a link to open, or the address
 * to paste into an app's connector settings. With none set, the hub's MCP
 * address to copy.
 */
import type { AgentSetup, AgentWay } from '../../../hub/src/agents.ts';
import { Icon } from '../kit/icon.tsx';
import { CopyButton } from '../kit/controls.tsx';

function CopyRow({ value, what, wrap }: { readonly value: string; readonly what: string; readonly wrap: boolean }) {
  return (
    <div className={`url${wrap ? ' run' : ''}`}>
      <code title={value}>{value}</code>
      <CopyButton text={value} label={`Copy ${what}`} className="btn ghost sm icon" />
    </div>
  );
}

function Way({ w }: { readonly w: AgentWay }) {
  const hint = w.hint ?? (w.action.kind === 'run' ? 'Run this once in a terminal:' : '');
  const a = w.action;
  return (
    <div className="way" data-client={w.client}>
      <span className="way-name">{w.name}</span>
      {hint ? <p>{hint}</p> : null}
      {a.kind === 'run' ? (
        <CopyRow value={a.command} what={`the ${w.name} command`} wrap />
      ) : a.kind === 'connector' ? (
        <CopyRow value={a.url} what="the Vantage address" wrap />
      ) : (
        <a className="btn sm" href={a.href} target="_blank" rel="noopener">
          {a.label}
          <Icon name="right" size={13} />
        </a>
      )}
    </div>
  );
}

export function AgentBox({ a }: { readonly a: AgentSetup }) {
  return (
    <div className="agent" id="agent">
      {a.ways.length ? (
        <>
          <p>Ask your assistant to record a decision, check a standard, or draw your system. It saves it here.</p>
          {a.ways.map((w) => (
            <Way key={w.client + w.name} w={w} />
          ))}
        </>
      ) : (
        <>
          <p>Point your agent at this hub's MCP server. What it writes shows up here.</p>
          <CopyRow value={a.mcpUrl} what="the MCP address" wrap={false} />
        </>
      )}
    </div>
  );
}
