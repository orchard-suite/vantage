/**
 * The job pages (VAN-3106, VAN-3112): Your jobs under Settings, a space's
 * Jobs, and the admin's Jobs, each built on the same job rows.
 */
import { WriteError } from "../kit/controls.tsx";
import { Alert } from "../kit/alert.tsx";
import type { FormEvent, ReactNode } from "react";
import type { ViewOf } from "../../../hub/src/web/views.ts";
import type { Share } from "../../../hub/src/web/jobs.ts";
import { PageHeader } from "../kit/marks.tsx";
import { ViewTabs } from "../kit/view-tabs.tsx";
import { JobTable, Meter, StopRow, ToolTable } from "../kit/jobs.tsx";
import { AdminAct, cols } from "../kit/admin.tsx";
import { Note, Sec } from "../kit/settings.tsx";
import { useWrite } from "../lib/write.ts";

const MeterError = ({ error }: { readonly error?: string }) =>
  error ? <Alert tone="bad">{`The meter could not be read: ${error}.`}</Alert> : null;

export function JobsView({ view: m }: { readonly view: ViewOf<"jobs"> }) {
  return (
    <>
      <PageHeader
        tile={{ form: "icon", icon: "play" }}
        title="Your jobs"
        help="Agent jobs an admin installed for you or in a space you own. Nothing runs until you turn it on."
      />
      <MeterError {...(m.error ? { error: m.error } : {})} />
      <Sec
        id="for-you"
        title="Jobs for you"
        lead="Each works for you alone, and acts as you. You turn it on, or an admin does for you."
      >
        {m.personal.length ? (
          <JobTable rows={m.personal} />
        ) : (
          <Note>
            No job is installed for you yet. An admin installs one when you ask.
          </Note>
        )}
      </Sec>
      <Sec
        id="spaces"
        title="Jobs in your spaces"
        lead="Each works on its space for no one person. You turn it on and set how it acts."
      >
        {m.spaces.length ? (
          <JobTable rows={m.spaces} />
        ) : (
          <Note>No job is installed in a space you own.</Note>
        )}
        {m.stops.map((s) => (
          <StopRow key={s.slug} s={s} />
        ))}
      </Sec>
      {m.tools.length ? (
        <Sec
          id="tools"
          title="Sprout's tools in your spaces"
          lead="Each gives Sprout tools for every person who belongs to its space, as that person. It runs nothing by itself. You turn it on."
        >
          <ToolTable rows={m.tools} />
        </Sec>
      ) : null}
    </>
  );
}

export function SpaceJobsView({
  view: m,
}: {
  readonly view: ViewOf<"space-jobs">;
}) {
  return (
    <div className="st-body wide">
      <PageHeader
        tile={{ form: "icon", icon: "play" }}
        title="Jobs"
        help={`Agents that work in ${m.name}. Each has its own switch, budget, and cost.`}
        sub={[m.summary]}
      />
      <MeterError {...(m.error ? { error: m.error } : {})} />
      <Sec
        id="space"
        title="Jobs for this space"
        lead={`Each works on the space for no one person.${m.holds ? " You turn it on and set how it acts." : " Its owner turns it on."}`}
      >
        {m.space.length ? (
          <JobTable rows={m.space} />
        ) : (
          <Note>No space job is installed here.</Note>
        )}
        {m.stop ? <StopRow s={{ ...m.stop, name: "Every job here" }} /> : null}
      </Sec>
      {m.tools.length ? (
        <Sec
          id="tools"
          title="Sprout's tools here"
          lead={`Each gives Sprout tools for every person who belongs here, as that person. It runs nothing by itself.${m.holds ? " You turn it on." : " Its owner turns it on."}`}
        >
          <ToolTable rows={m.tools} />
        </Sec>
      ) : null}
      {m.mine.length ? (
        <Sec
          id="for-you"
          title="Jobs for you"
          lead="Each works for you alone, and acts as you."
        >
          <JobTable rows={m.mine} />
        </Sec>
      ) : null}
      {m.people.length ? (
        <Sec
          id="for-people"
          title="Jobs for people here"
          lead="Each works for one person, and acts as them. As an admin, you turn it on, pick its settings, and run it for them."
        >
          <JobTable rows={m.people} />
        </Sec>
      ) : null}
      <Sec id="add" title="Add a job">
        {m.admin ? (
          <a
            className="btn sm primary"
            href={`/admin/jobs?tab=add&workspace=${encodeURIComponent(m.slug)}#install`}
          >
            Add a job
          </a>
        ) : (
          <Note>
            A System admin adds a job here, from the catalog's templates. Ask one
            for the job you want.
          </Note>
        )}
      </Sec>
    </div>
  );
}

const list = (v: string): string[] =>
  v
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean);

/** A form that posts its fields through one write, then reads the page again. */
function JobForm({
  build,
  children,
  button,
}: {
  readonly build: (f: FormData) => readonly [string, string, unknown];
  readonly children: ReactNode;
  readonly button: string;
}) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const [method, url, body] = build(new FormData(e.currentTarget));
    void w.run(method, url, body);
  };
  return (
    <form className="st-jf" onSubmit={submit}>
      {children}
      <button className="btn sm primary" type="submit" disabled={w.busy}>
        {button}
      </button>
      <WriteError text={w.error ?? null} />
    </form>
  );
}

const text = (f: FormData, k: string): string => String(f.get(k) ?? "").trim();

function Offer({
  o,
}: {
  readonly o: NonNullable<ViewOf<"admin-jobs">["add"]>["offer"];
}) {
  if (o.kind === "none")
    return (
      <Note>
        This hub reads no catalog (CATALOG_ASK), so it has no templates to
        install.
      </Note>
    );
  if (o.kind === "error")
    return <Alert tone="bad">{`The catalog did not answer: ${o.error}.`}</Alert>;
  return (
    <>
      <JobForm
        button="Install, off"
        build={(f) => {
          const people = list(text(f, "people"));
          return [
            "POST",
            "/api/v1/installs",
            {
              workspace: text(f, "workspace"),
              template: text(f, "template"),
              ...(people.length ? { people } : {}),
              ...(text(f, "request") ? { request: text(f, "request") } : {}),
            },
          ];
        }}
      >
        <label>
          <span>Template</span>
          <select className="field" name="template" required>
            {o.templates.map((x) => (
              <option
                key={x.name}
                value={x.name}
              >{`${x.title} (${x.mode} job)`}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Space</span>
          <select
            className="field"
            name="workspace"
            required
            defaultValue={o.into ?? o.targets[0]?.slug}
          >
            {o.targets.map((w) => (
              <option key={w.slug} value={w.slug}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>People it serves, for a personal job</span>
          <input
            className="field"
            name="people"
            placeholder="Addresses, comma between"
          />
        </label>
        <label>
          <span>The request it answers</span>
          <input
            className="field"
            name="request"
            placeholder="Item key, such as REQ-12"
          />
        </label>
      </JobForm>
      <JobForm
        button="Install into each, off"
        build={(f) => [
          "POST",
          "/api/v1/jobs/rules",
          { template: text(f, "template"), fit: text(f, "fit") },
        ]}
      >
        <label>
          <span>Template</span>
          <select className="field" name="template" required>
            {o.templates.map((x) => (
              <option
                key={x.name}
                value={x.name}
              >{`${x.title}${x.fits.length ? ` (fits ${x.fits.join(", ")})` : ""}`}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Into every space of a kind</span>
          <input
            className="field"
            name="fit"
            required
            placeholder="personal, team, program, program:KEY, scope:KEY"
          />
        </label>
      </JobForm>
    </>
  );
}

function ShareRow({
  s,
  label,
  line,
}: {
  readonly s: Share;
  readonly label: string;
  readonly line?: string;
}) {
  return (
    <div className="st-tr">
      <div className="st-td">
        {line ? (
          <span className="st-who">
            <b>{s.name}</b>
            <small>{line}</small>
          </span>
        ) : (
          <b>{s.name}</b>
        )}
      </div>
      <div className="st-td" data-l={label}>
        <span className="st-num">{s.text}</span>
        <span className="st-meter" aria-hidden="true">
          <i style={{ width: `${s.pct}%` }} />
        </span>
      </div>
    </div>
  );
}

export function AdminJobsView({
  view: m,
}: {
  readonly view: ViewOf<"admin-jobs">;
}) {
  return (
    <div className="adm jb">
      <PageHeader
        tile={{ form: "icon", icon: "play" }}
        title="Jobs"
        help="Agent templates the runtime runs, installed into one space or into every space of a kind. Nothing is installed by default, and an install starts off."
        sub={[m.summary]}
      />
      <ViewTabs label="Jobs" tabs={m.tabs} />
      <MeterError {...(m.error ? { error: m.error } : {})} />
      {m.installs ? (
        m.installs.groups.length ? (
          <>
            <p className="sec-note">
              Each job with its switch, Run now, last run, and spend, by
              space. A personal job shows once for each person it serves,
              and you act for them.
            </p>
            {m.installs.groups.map((g) => (
              <Sec key={g.slug} id={`in-${g.slug}`} title={g.name}>
                <JobTable rows={g.rows} />
                <StopRow s={g.stop} />
              </Sec>
            ))}
          </>
        ) : (
          <Sec id="installs" title="Every install">
            <Note>No job is installed yet.</Note>
          </Sec>
        )
      ) : null}
      {m.add ? (
        <>
          <Sec
            id="install"
            title="Install a job"
            lead="A personal job names the people it serves, and each turns it on for themselves. With a request, the request moves to accepted in the same act."
          >
            <Offer o={m.add.offer} />
          </Sec>
          <Sec
            id="rules"
            title="Installed by kind"
            lead="A template installed into every space of a kind reaches each new one as it is made. Each install starts off."
          >
            {m.add.rules.length ? (
              <div className="st-tbl" style={cols("minmax(0,1fr) 96px")}>
                {m.add.rules.map((r) => (
                  <div key={r.id} className="st-tr">
                    <div className="st-td">
                      <span className="st-who">
                        <b>{r.template}</b>
                        <small>Into {r.fit}, now and as each is made{r.on ? ', each turned on' : ''}.</small>
                        <small>Since {r.since}.</small>
                        {r.differs.map((d) => (
                          <small key={d}>{d}, apart from this rule.</small>
                        ))}
                      </span>
                      <RuleChange r={r} />
                    </div>
                    <div className="st-td end">
                      <AdminAct
                        label="Remove"
                        method="DELETE"
                        url={`/api/v1/jobs/rules/${encodeURIComponent(r.id)}`}
                        tone="danger"
                        confirm={`Remove ${r.template} from ${r.fit}? The installs it made go too.`}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Note>No template is installed by kind.</Note>
            )}
          </Sec>
        </>
      ) : null}
      {m.spend ? <Spend s={m.spend} /> : null}
    </div>
  );
}

/** A rule's settings, changed once for every space it installed into: a space that set its own keeps it. */
function RuleChange({
  r,
}: {
  readonly r: NonNullable<ViewOf<"admin-jobs">["add"]>["rules"][number];
}) {
  return (
    <details className="st-jm">
      <summary>Change for every space</summary>
      <JobForm
        button="Save"
        build={(f) => [
          "PATCH",
          `/api/v1/jobs/rules/${encodeURIComponent(r.id)}`,
          {
            acts: text(f, "acts"),
            guidance: text(f, "guidance"),
            ...(r.outside ? { outside: text(f, "outside") } : {}),
          },
        ]}
      >
        <small>Each space that still holds the old value takes the new one.</small>
        <label>
          <span>Acts</span>
          <select className="field" name="acts" defaultValue={r.acts}>
            <option value="suggest">Suggests changes</option>
            <option value="do">Makes changes</option>
          </select>
        </label>
        {r.outside ? (
          <label>
            <span>Requests from outside the team</span>
            <select className="field" name="outside" defaultValue={r.outside}>
              <option value="strict">Checked strictly</option>
              <option value="open">Checked by the usual questions</option>
            </select>
          </label>
        ) : null}
        <label>
          <span>Guidance</span>
          <textarea
            className="field"
            name="guidance"
            rows={3}
            maxLength={4000}
            defaultValue={r.guidance}
          />
        </label>
      </JobForm>
    </details>
  );
}

function Spend({
  s,
}: {
  readonly s: NonNullable<ViewOf<"admin-jobs">["spend"]>;
}) {
  return (
    <>
      <Sec
        id="by-workspace"
        title="By space"
        lead="What each space's jobs spent this month."
      >
        {s.byWorkspace.length ? (
          <div className="st-tbl" style={cols("minmax(0,1fr) minmax(0,1fr)")}>
            {s.byWorkspace.map((x) => (
              <ShareRow key={x.name} s={x} label="Spent" />
            ))}
          </div>
        ) : (
          <Note>Nothing spent yet.</Note>
        )}
      </Sec>
      <Sec
        id="judging"
        title="How the sorting agents judged"
        lead="Each sorting agent's calls this month, across every space it works in. A call a person overruled is the one to learn from: a line the program has not written down yet, or a case to test it on."
      >
        {s.judging.length ? (
          <div className="st-tbl" style={cols("minmax(0,1.6fr) minmax(0,1fr)")}>
            {s.judging.map((a) => (
              <ShareRow key={a.name} s={a} label="Overruled" line={a.line} />
            ))}
          </div>
        ) : (
          <Note>No sorting agent has weighed a request this month.</Note>
        )}
      </Sec>
      <Sec
        id="acts"
        title="What people undid"
        lead="Each move a job makes for a person shows in their Inbox with Undo and Dismiss. A high share undone says the job needs tuning."
      >
        {s.acts.length ? (
          <div className="st-tbl" style={cols("minmax(0,1.6fr) minmax(0,1fr)")}>
            {s.acts.map((a) => (
              <ShareRow key={a.name} s={a} label="Undone" line={a.line} />
            ))}
          </div>
        ) : (
          <Note>No job has moved anything for a person yet.</Note>
        )}
      </Sec>
      <Sec
        id="limits"
        title="Models and cap"
        lead="The models an install may pick in place of its template's, the one you name as strongest, and a cap on what every job spends together in a month. A fire past the cap holds back until the month turns."
      >
        <JobForm
          button="Save"
          build={(f) => [
            "PUT",
            "/api/v1/jobs/settings",
            {
              models: list(text(f, "models")),
              strongest: text(f, "strongest") || null,
              cap: text(f, "cap") === "" ? null : Number(text(f, "cap")),
            },
          ]}
        >
          <label>
            <span>Models a job may pick</span>
            <input
              className="field"
              name="models"
              defaultValue={s.models}
              placeholder="None: each job runs its template's own"
            />
          </label>
          <label>
            <span>Your strongest model</span>
            <input
              className="field"
              name="strongest"
              defaultValue={s.strongest}
              placeholder="None: no job may ask for the strongest"
            />
          </label>
          <label>
            <span>Cap on every job together, USD a month</span>
            <input
              className="field"
              type="number"
              min={0}
              step={1}
              name="cap"
              defaultValue={s.cap ?? ""}
              placeholder="No cap"
            />
          </label>
        </JobForm>
      </Sec>
    </>
  );
}
