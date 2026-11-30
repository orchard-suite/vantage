-- A kind's definition is setup, not a roadmap (VAN-3068): a document that
-- defines a kind and draws no view of its own takes the form kind, and is
-- listed under its workspace's settings. Every roadmap form is read again
-- from its head, by the next list or draw.
update documents set form = null where form = 'roadmap';
