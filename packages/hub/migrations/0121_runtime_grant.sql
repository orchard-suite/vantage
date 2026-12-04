-- Whether the job runtime holds a person's grant from the sign-in provider
-- (VAN-3114): held, none, or null while the runtime has not said. A page
-- load reads only this to decide whether the person's visit passes.
alter table users add column runtime_grant text check (runtime_grant in ('held', 'none'));
