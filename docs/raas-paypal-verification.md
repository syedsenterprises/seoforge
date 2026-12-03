# RaaS payment verification — deploy + enable (2026-12-04, fix for M1)

The Fixes (`/fixes`, $5/issue) and links (`/raas`, $30/link) checkouts are
plain PayPal `_xclick` links. The amount in the URL is editable in the
browser and the `?paid=1` return proves nothing, so the pages no longer
treat a PayPal return as payment. A payment counts only when PayPal itself
confirms it, through one of the two paths below. **Path A (IPN) is the one
to enable — it needs no PayPal dashboard change.** Path B (webhook) is a
fallback for the same events.

## Path A — IPN (primary, no dashboard change)

PayPal sends an Instant Payment Notification to the `notify_url` that is
already in every RaaS payment link:

`https://mzbesucdnjecinkdawzy.supabase.co/functions/v1/raas-paypal-ipn`

1. **Apply the SQL migration.** Supabase dashboard → SQL Editor → paste
   `database/security-fixes-2026-12-04.sql` → Run. This creates the
   `raas_payments` table (service-role only) and the `claim_ip_request`
   rate-limit function.
2. **Deploy the two new functions** (from the repo root, with the Supabase
   CLI signed in to the project):
   ```text
   supabase functions deploy raas-paypal-ipn
   supabase functions deploy raas-payment-status
   ```
   Also redeploy the changed functions so the fixes go live:
   ```text
   supabase functions deploy fetch-proxy ai-agent pagespeed google-oauth paypal-webhook
   ```
   No new secrets are needed: the IPN listener uses the existing
   `PAYPAL_MODE` secret (`live`/`sandbox`). The optional
   `RAAS_PAYPAL_EMAIL` secret defaults to `syedsinterprises@gmail.com`.
3. **Test without spending money — PayPal IPN Simulator.** PayPal
   Developer dashboard → IPN Simulator → enter the listener URL above →
   Transaction type `web_accept`, `payment_status` Completed,
   `mc_gross` 5.00, `mc_currency` USD, `receiver_email`
   syedsinterprises@gmail.com, `invoice` a test order id such as
   `SF-20261204-TEST0001`, `txn_id` anything unique → Send IPN. Then call
   the status endpoint (or open the Fixes page with that test order saved
   in the browser and use "Check payment status") — it must report the
   $5.00 payment as verified. Delete the test row afterwards in the
   Supabase table editor (`raas_payments`, that order id) so it can never
   be mistaken for a real payment.

How it works: PayPal POSTs the IPN to the listener, the listener posts it
straight back to PayPal (`cmd=_notify-validate`) and only trusts it when
PayPal answers `VERIFIED`, then checks `payment_status=Completed`,
`txn_type=web_accept`, currency USD, receiver = the RaaS PayPal address,
and a valid order id — then records amount + transaction id in
`raas_payments`. The Fixes/proof pages ask `raas-payment-status` for that
order id and mark it paid only when a record exists **and** the confirmed
amount equals the order total. An underpayment (`$0.01` on a `$15` order)
is shown as an underpayment and the order stays unpaid.

## Path B — PayPal webhook (fallback, 2 minutes in the dashboard)

Only needed if IPN ever stops arriving. The existing webhook already
verifies subscription events; it now also handles `PAYMENT.SALE.COMPLETED`
for RaaS sales (same signature verification, same `raas_payments` table).

1. PayPal dashboard → Developer → My Apps & Credentials → the app that
   owns the `PAYPAL_WEBHOOK_ID` secret → Webhooks → open the existing
   webhook (the one whose ID is in Supabase secrets).
2. Under "Event types", add **Payment sale completed**
   (`PAYMENT.SALE.COMPLETED`). Save. No URL change, no new webhook.
3. Test it with the PayPal webhook simulator (Developer → Webhooks →
   Simulator): event `PAYMENT.SALE.COMPLETED`, resource with
   `state: "completed"`, `invoice_number` a test order id,
   `amount: {total: "5.00", currency: "USD"}`. Then check the status
   endpoint for that order id and delete the test row afterwards (see
   Path A step 3).

## What still needs a human

- **Verify every payment in PayPal before doing work.** The verification
  proves PayPal charged the stated amount for that order id; it does not
  check the amount against the *quoted* price for that buyer (orders live
  in the buyer's browser, so the server has no expected total to compare
  against — the page compares against the total stored in that browser).
  If a buyer edits the amount down, the page now shows the real confirmed
  amount and flags the mismatch — but only the seller reading PayPal
  closes the loop on a refunded or disputed payment.
- **Refunds/chargebacks do not auto-unverify.** A refunded RaaS payment
  stays "verified" in `raas_payments` until the seller removes the row in
  the Supabase table editor. Check PayPal before publishing a link.
