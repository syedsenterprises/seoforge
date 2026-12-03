-- Security fixes 2026-12-04 — apply in the Supabase SQL editor (project
-- mzbesucdnjecinkdawzy), then deploy the new/changed edge functions with
-- `supabase functions deploy`. Until this runs, the RaaS payment-status
-- endpoint answers {verified:false, unavailable:true} and the anonymous
-- rate limits are best-effort no-ops — the site keeps working, nothing
-- verifies. See docs/raas-paypal-verification.md for the full steps.
begin;

-- M1: verified RaaS payments. Written ONLY by the service role (the IPN
-- listener raas-paypal-ipn and the PayPal webhook PAYMENT.SALE.COMPLETED
-- handler), both of which verify with PayPal before writing. One row per
-- order id; a repeat notification updates the row. No client ever writes
-- here: anon/authenticated have no access at all.
create table if not exists public.raas_payments(
  order_id text primary key,
  txn_id text not null unique,
  amount_usd numeric(10,2) not null,
  currency text not null default 'USD',
  payer_email text not null default '',
  payment_status text not null default 'completed',
  verified_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.raas_payments enable row level security;
revoke all on public.raas_payments from anon, authenticated;
grant all on public.raas_payments to service_role;

-- L1: per-IP rate limits for the anonymous edge functions (fetch-proxy,
-- pagespeed, ai-agent, raas-payment-status). The IP is SHA-256-hashed in
-- the function before it ever reaches the database — no raw IP is stored.
create table if not exists public.api_ip_rate_limits(
  ip_hash text not null,
  action text not null,
  window_start timestamptz not null,
  requests int not null,
  primary key(ip_hash, action)
);
alter table public.api_ip_rate_limits enable row level security;
revoke all on public.api_ip_rate_limits from anon, authenticated;
grant all on public.api_ip_rate_limits to service_role;
create or replace function public.claim_ip_request(p_ip_hash text, p_action text, p_limit int)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n int; w timestamptz:=date_trunc('minute',now());
begin
 insert into public.api_ip_rate_limits values(p_ip_hash,p_action,w,1)
 on conflict(ip_hash,action) do update set
 requests=case when public.api_ip_rate_limits.window_start=excluded.window_start then public.api_ip_rate_limits.requests+1 else 1 end,
 window_start=excluded.window_start returning requests into n;
 return n<=p_limit;
end $$;
revoke all on function public.claim_ip_request(text,text,int) from public,anon,authenticated;
grant execute on function public.claim_ip_request(text,text,int) to service_role;
commit;
