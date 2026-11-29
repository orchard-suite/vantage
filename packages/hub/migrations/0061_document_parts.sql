-- How much a document holds, in its form's own word (VAN-3041): picture
-- views for a diagram, pages for pages, slides for a deck. A workspace card
-- says it ("35 slides") in place of a count of views. Kept beside the form
-- by every save, and by a draw of a document saved before it was kept.
alter table documents add column parts int;
