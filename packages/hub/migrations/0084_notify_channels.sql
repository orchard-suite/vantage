-- Each kind of notification reaches a person on a channel: email, the
-- inbox alone, or off (VAN-6003). A person stores only the kinds they moved
-- from the default; null follows the defaults. A pick saved before this
-- held the kinds a person heard: each kind it left out is now off, and
-- drift, which starts off, is now email for a person who turned it on.
alter table users add column notify jsonb;

update users u
   set notify = (
     select jsonb_object_agg(k, case when u.notify_kinds ? k then 'email' else 'off' end)
       from jsonb_array_elements_text('["drift","review","publication-failed","status","assigned","delegated","waiting","question","answered","mention","due-soon","overdue","lapsed","refused","insight","proof"]'::jsonb) as k
      where (k = 'drift') = (u.notify_kinds ? k)
   )
 where notify_kinds is not null;

update users set notify = null where notify = '{}'::jsonb;

alter table users drop column notify_kinds;
