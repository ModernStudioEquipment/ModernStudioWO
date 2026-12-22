-- Costing v2: discounts, material waste, and shop-wide pricing settings.
--
-- product_costs gains:
--   discount       the discount given on this product: a percent, or dollars off
--   discount_kind  'pct' (discount is a percent) or 'amt' (dollars off)
--   waste_pct      material waste allowance: offcuts, scrap fabric, setup parts
--
-- costing_settings is one row of shop-wide numbers that every product is
-- priced with:
--   overhead_pct   shop overhead (rent, power, tooling) as a % of direct cost
--   fee_pct        card / platform fees as a % of what the customer pays
--   target_margin  the margin the shop aims for; under it is flagged
--
-- Safe to run more than once. The app works before this is run (it keeps
-- these numbers on the computer they were typed on, and says so).

alter table public.product_costs add column if not exists discount      numeric(12,4);
alter table public.product_costs add column if not exists discount_kind text not null default 'pct';
alter table public.product_costs add column if not exists waste_pct     numeric(6,3);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'product_costs_discount_kind_check') then
    alter table public.product_costs add constraint product_costs_discount_kind_check check (discount_kind in ('pct', 'amt'));
  end if;
end $$;

create table if not exists public.costing_settings (
  id            smallint primary key default 1 check (id = 1),
  overhead_pct  numeric(6,3) not null default 0,
  fee_pct       numeric(6,3) not null default 0,
  target_margin numeric(6,3) not null default 25,
  updated_at    timestamptz not null default now()
);
insert into public.costing_settings (id) values (1) on conflict (id) do nothing;

alter table public.costing_settings enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'costing_settings' and policyname = 'office full access') then
    create policy "office full access" on public.costing_settings for all to authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'costing_settings') then
    alter publication supabase_realtime add table public.costing_settings;
  end if;
end $$;
revoke all on public.costing_settings from anon;
