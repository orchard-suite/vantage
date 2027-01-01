-- What a run may spend is an admin's limit alone (VAN-5106), and the sum a
-- person once set on the Start card holds nothing: its table goes.
-- locks: item_rows, orgs, run_budgets
drop table if exists run_budgets;
