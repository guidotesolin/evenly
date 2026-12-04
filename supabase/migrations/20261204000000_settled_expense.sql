-- An expense settled on its own (rent paid back right away): it stays in the list and the month's
-- totals, but drops out of the running balance. Unsettling puts it back.
alter table public.shared_movements add column settled boolean not null default false;

-- Same as the schema migration, minus settled expenses (reimbursements are never settled).
create or replace view public.household_balances
with (security_invoker = true)
as
with deltas as (
  select household_id, paid_by as user_id, amount::numeric as delta
  from public.shared_movements
  where not settled
  union all
  select m.household_id, p.user_id,
    -(m.amount::numeric / public.participant_count(m.household_id, m.occurred_on))
  from public.shared_movements m
  cross join lateral public.household_participants(m.household_id, m.occurred_on) as p(user_id)
  where m.kind = 'expense' and not m.settled
  union all
  select household_id, paid_to, -amount::numeric
  from public.shared_movements
  where kind = 'reimbursement'
)
select hm.household_id, hm.user_id, coalesce(sum(d.delta), 0) as balance
from public.household_members hm
left join deltas d on d.household_id = hm.household_id and d.user_id = hm.user_id
group by hm.household_id, hm.user_id;

-- Toggles `settled` on any expense of the caller's household, derived ones included (RLS keeps
-- clients off those, so this is security definer and touches only that column). Returns the id,
-- or no row when the expense is gone or isn't the caller's to touch.
create function public.set_expense_settled(target_movement uuid, value boolean)
returns table (id uuid)
language sql
security definer
set search_path = ''
as $$
  update public.shared_movements m
  set settled = value
  where m.id = target_movement
    and m.kind = 'expense'
    and public.is_active_member(m.household_id, (select auth.uid()))
  returning m.id;
$$;
