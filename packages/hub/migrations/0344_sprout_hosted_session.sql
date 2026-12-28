-- An agent's call is read for the conversation its session works: on a
-- person's own machine the session is what the host opened for it.
create index sprout_hosted_session on sprout_hosted (session) where session is not null;
