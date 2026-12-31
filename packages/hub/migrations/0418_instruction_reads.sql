-- What an administrator sees of the instructions each person's agents read
-- (VAN-2038, VAN-5048), kept so the Control room works none of it out as it
-- opens (VAN-3123).
-- locks: orgs, users, person_prefs, voices, run_news, person_places
--
-- own_words is how long a person's own words are: lengths and counts alone,
-- never a word of them. Whoever changes one of the three settings they are
-- made of queues a count of that person; the organization's form, and a
-- voice, change what everybody's cards say, so those queue one of everyone.
create table own_words (
  user_id text primary key references users(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  facts integer not null,
  cards integer not null,
  standing integer not null,
  -- How many facts they keep, and how many of their cards say something.
  kept_facts integer not null,
  kept_cards integer not null,
  counted_at timestamptz not null default now()
);
create index own_words_org on own_words (org_id);

-- Which version of each layer the instructions on a person's computer hold,
-- from the last session that started there, and whether an administrator
-- asked its open sessions to read them again.
create table computer_reads (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  machine text not null,
  layers jsonb not null,
  run text,
  read_at timestamptz not null default now(),
  asked_at timestamptz,
  primary key (org_id, user_id, machine)
);

-- A department an administrator picked for somebody the catalog does not
-- place: the catalog's own fill leaves it, and takes it over once it names one.
alter table person_places add column by_hand boolean not null default false;

-- A session hears that its instructions changed the way it hears a person's note.
alter table run_news drop constraint run_news_kind_check;
alter table run_news add constraint run_news_kind_check check (kind in ('heard', 'done', 'stopped', 'resumed', 'reread'));

create function own_words_due(org text, person text) returns void language plpgsql as $$
begin
  if org is null then
    return;
  end if;
  insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
    values (md5(random()::text || clock_timestamp()::text), org, 'own-words', case when person is null then '{}'::jsonb else jsonb_build_object('user', person) end, now(), 3, 'own-words:' || coalesce(person, 'org:' || org))
    on conflict (dedupe_key) where state = 'queued' do nothing;
end;
$$;

create function own_words_pref() returns trigger language plpgsql as $$
declare
  person text := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  pref text := case when tg_op = 'DELETE' then old.name else new.name end;
begin
  if pref in ('sprout.instructions', 'person.facts', 'sprout.cards') then
    perform own_words_due((select org_id from users where id = person), person);
  end if;
  return null;
end;
$$;
create trigger own_words_pref after insert or update or delete on person_prefs for each row execute function own_words_pref();

create function own_words_voice() returns trigger language plpgsql as $$
begin
  perform own_words_due(new.org_id, new.user_id);
  return null;
end;
$$;
create trigger own_words_voice after insert on voices for each row execute function own_words_voice();

-- Everyone's are counted once, once the release that knows the job has taken over.
insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
  select md5(random()::text || clock_timestamp()::text || o.id), o.id, 'own-words', '{}'::jsonb, now() + interval '5 minutes', 3, 'own-words:org:' || o.id from orgs o
   where exists (select 1 from users where org_id = o.id)
  on conflict (dedupe_key) where state = 'queued' do nothing;
