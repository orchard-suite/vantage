/**
 * What each mark on Your day means, opened from its strip and grouped by
 * lane: each entry draws the lane's own mark, so the key cannot say one
 * thing while the ribbon draws another. The calls are there only for a
 * person who answers or runs a call queue.
 */
import type { ReactNode } from 'react';
import { Icon } from '../kit/icon.tsx';

const Group = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <div className="rb-kg">
    <p>{title}</p>
    <div>{children}</div>
  </div>
);

export function Key({ calls }: { readonly calls: boolean }) {
  return (
    <details className="rb-key">
      <summary>Key</summary>
      <div className="rb-keys">
        <Group title="Calendar">
          <span><i className="rb-mf out">AE</i>From outside your organization</span>
          <span><i className="rb-clash" />Two at once</span>
          <span><em className="rb-reply">Reply?</em>You have not answered the invite</span>
          <span><i className="rb-while-n"><span><Icon name="mail" size={10} />3</span></i>Came while you talked</span>
        </Group>
        <Group title="Comms">
          <span><i className="rb-dot dk-mail-in m-face"><span>AE</span><i className="rb-way">{'\u2193'}</i></i>A colleague wrote to you</span>
          <span><i className="rb-dot dk-mail-out m-face"><span>AE</span><i className="rb-way">{'\u2191'}</i></i>You wrote to a colleague</span>
          <span><i className="rb-dot dk-mail-in m-bell"><Icon name="bell" size={9} /></i>An alert from inside</span>
          <span><i className="rb-dot dk-mail-in" />Mail</span>
          <span><i className="rb-owes" />Not answered yet</span>
          <span><i className="rb-dot dk-said-in m-said" />A Teams chat</span>
          <span><i className="rb-dot dk-said-out m-said m-out" />You wrote in Teams</span>
          <span><i className="rb-dot dk-said-in m-said m-chan"><span>#</span></i>A post in a channel you are in</span>
          <span><i className="rb-dot dk-mail-in m-ext" />From or to outside your organization</span>
          <span><i className="rb-dot dk-mail-in m-small" />Sorted into Other</span>
          <span><i className="rb-dot dk-mail-in m-face m-mgr"><span>AE</span><i className="rb-boss" /></i>From or to your manager</span>
          <span><i className="rb-dot dk-mail-in m-imp" />Marked important</span>
          <span><i className="rb-dot dk-mail-in m-gone" />Deleted or archived since</span>
          <span><i className="rb-dot dk-mail-out" />Sent, with a line to what it answers</span>
        </Group>
        {calls ? (
          <Group title="Calls">
            <span><i className="rb-call-d"><Icon name="phone" size={9} /></i>You took it</span>
            <span><i className="rb-call-d peer"><Icon name="phone" size={9} /></i>It rang you, a teammate took it</span>
            <span><i className="rb-miss"><Icon name="phone" size={9} /></i>It rang, nobody took it</span>
            <span><i className="rb-miss none"><Icon name="phone" size={9} /></i>It rang no one</span>
            <span><i className="rb-miss"><Icon name="mic" size={9} /></i>Missed, and they left a voicemail</span>
            <span><i className="rb-back-ok"><Icon name="phone" size={9} /></i>You or a teammate called back</span>
            <span><i className="rb-back-ok"><Icon name="mail" size={9} /></i>Someone emailed them back</span>
            <span><i className="rb-back-ok"><Icon name="check" size={9} /></i>They called again and got through</span>
          </Group>
        ) : null}
        <Group title="Work">
          <span><i className="rb-ln s-open"><i /><i className="rb-end"><Icon name="inbox" size={10} /></i></i>Waits on you</span>
          <span><i className="rb-ln s-approved"><i /><i className="rb-end"><Icon name="check" size={10} /></i></i>As long as it sat, then settled</span>
          <span><i className="rb-ln s-declined"><i /><i className="rb-end"><Icon name="close" size={10} /></i></i>Declined</span>
          <span><i className="rb-pin dk-closed"><Icon name="check" size={12} /></i>You closed it</span>
          <span><i className="rb-pin dk-run"><Icon name="bot" size={12} /></i>Your agents closed it</span>
        </Group>
        <Group title="Made for you">
          <span><i className="rb-mp"><Icon name="page" size={12} /></i>Came on its schedule</span>
          <span><i className="rb-mp hand"><Icon name="page" size={12} /></i>Made by hand</span>
          <span><i className="rb-mp m-new"><Icon name="page" size={12} /></i>Not opened yet</span>
          <span><i className="rb-mp miss"><Icon name="close" size={12} /></i>Did not run</span>
          <span><i className="rb-mp due"><Icon name="clock" size={12} /></i>Next due</span>
        </Group>
        <Group title="Agents">
          <span><i className="rb-ka s-working" />Working</span>
          <span><i className="rb-ka s-waiting" />Waits on you</span>
          <span><i className="rb-ka s-stopped" />Stopped</span>
          <span><i className="rb-ka s-finished" />Done</span>
          <span><i className="rb-ka thin" />Open, nothing working</span>
          <span><i className="rb-jt" />A job that ran</span>
          <span><i className="rb-jt made" />A job that made a page</span>
        </Group>
        <Group title="Slim rows">
          <span><i className="rb-sd bare c-in"><b>4</b></i>Four that came close together</span>
          <span><i className="rb-sd bare c-in" />Came to you</span>
          <span><i className="rb-sd bare c-out" />You sent it</span>
          <span><i className="rb-sd c-owed"><Icon name="mail" size={9} /></i>Not answered yet</span>
          {calls ? (
            <>
              <span><i className="rb-sd p-owed"><Icon name="phone" size={9} /></i>Still owed a call</span>
              <span><i className="rb-sd p-miss"><Icon name="phone" size={9} /></i>Missed, and owed no more</span>
              <span><i className="rb-sd bare p-peer" />A teammate took it</span>
            </>
          ) : null}
        </Group>
      </div>
    </details>
  );
}
