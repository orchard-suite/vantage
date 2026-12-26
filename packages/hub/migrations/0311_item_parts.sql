-- The parts of a program read each item is a candidate of (VAN-3123
-- points 1 and 2), kept with its facts by the one module that writes them
-- (src/tracking/item-facts.ts), from the rules in src/tracking/item-parts.ts.
-- Each row holds the item's scope and program as its facts do, so a part
-- reads the candidates of a scope's tree by index alone. Like the facts, it
-- holds no foreign key to the item's row. The facts' version moves with
-- this table, so the read model works every row out again.
create table item_parts (
  item_id text not null,
  part text not null,
  org_id text not null,
  scope text,
  program text,
  primary key (item_id, part)
);
create index item_parts_scope on item_parts (org_id, part, scope);
create index item_parts_program on item_parts (org_id, part, program) where program is not null;
