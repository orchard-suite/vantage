-- The Floor (VAN-5017): people steer, stop, and resume agent runs. A run
-- hears on its next beat what people said and did to it since the beat
-- before (told_at): notes on the items it claims, stops, and a resume. A
-- resume lifts a person's stop: the run may take back the items it was
-- stopped on, and its fence no longer refuses it there.
alter table runs add column told_at timestamptz;
alter table runs add column resumed_at timestamptz;
alter table runs add column resumed_by text;

-- A standing delegation names the acts its agent may never take, not even
-- in a proposal, beside the acts it may take alone; every other act it
-- asks first. A change to its terms is an event of its own.
alter table standing_delegations add column never jsonb not null default '[]'::jsonb;
