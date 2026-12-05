/**
 * Who a stretch of the item feed concerns, as SQL. It imports nothing, so
 * the teller and the Desk's model can both read it whichever loads first.
 */

/**
 * The people an event concerns: those its item names, holds, watches, or
 * is claimed by, the person a claim or a release names, and whoever held
 * the claim it took over.
 */
export const CONCERNS = `
  select e.kind_id, p.user_id
    from item_events e join item_rows i on i.id = e.item_id
    left join lateral (
      select n.subject_id as user_id from item_named n where n.item_id = e.item_id and n.subject_kind = 'user'
      union select jsonb_array_elements_text(i.holders)
      union select jsonb_array_elements_text(i.watchers)
      union select i.claim_user
      union select e.data ->> 'userId'
      union select (select c.data ->> 'userId' from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position < e.position order by c.position desc limit 1)
             where e.type in ('claimed', 'released')
    ) p on true
   where e.position > $1 and e.position <= $2`;
