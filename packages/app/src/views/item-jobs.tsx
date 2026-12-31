/**
 * The jobs that already do what a request asks (VAN-3155), for its team: what
 * each does, where it stands for the person who asked, and, for whoever may,
 * the one act that turns it on for them and resolves the request.
 */
import type { JobForAsker } from '../../../hub/src/jobs/answers.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useWrite } from '../lib/write.ts';

function Job({ j }: { readonly j: JobForAsker }) {
  const w = useWrite();
  const act = j.turnOn;
  return (
    <li>
      <Icon name="bot" size={16} />
      <div>
        {j.href ? (
          <a className="link" href={j.href}>
            {j.does}
          </a>
        ) : (
          <b>{j.does}</b>
        )}
        <span>{`The ${j.title} job \u00b7 ${j.says}`}</span>
        {act ? (
          <button type="button" className="btn sm" disabled={w.busy} title="Turns the job on for the person who asked, resolves this request, and tells them" onClick={() => void w.run('POST', act.api, act.body)}>
            Turn it on for them
          </button>
        ) : null}
        <WriteError text={w.error} />
      </div>
    </li>
  );
}

export function JobsThatDoIt({ jobs }: { readonly jobs: readonly JobForAsker[] }) {
  return (
    <section className="rj" aria-label="Jobs that already do this">
      <h2>{jobs.length === 1 ? 'A job already does this' : 'Jobs already do this'}</h2>
      <ul>
        {jobs.map((j) => (
          <Job key={j.name} j={j} />
        ))}
      </ul>
    </section>
  );
}
