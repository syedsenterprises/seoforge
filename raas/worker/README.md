# RaaS worker — order queue

The order queue is the email inbox plus a LOCAL order ledger kept outside
this (public) repo — customer records are never committed here (security
fix 2026-12-04; `raas/orders.json` was removed from the repo, `.gitignore`
blocks it). An order arrives when a client sends the order form (mailto to
syedsinterprises@gmail.com) or a downloaded order JSON. There is no
backend in v1. The worker — human now, a GPU AI worker later — works
the queue in this order:

## 1. Pick up an order

- Read the order email or JSON. Append the order to the LOCAL order ledger
  (outside the repo — never commit customer records) under `queue` with
  status: "queued".
- Confirm by email within 24 hours: order ID, site, price, 3-day
  turnaround. No payment is requested at this stage.

## 2. Publish the link

- Write a real article of 800+ words for the chosen site, on topic
  for that site's readers. Estate Path = real estate.
  LookForIt = AI tools. Hub = startups and SEO.
- Place the client's link inside the article body with the exact
  target URL and anchor text from the order. Mark it
  `rel="sponsored"`.
- Record the article URL as `host_page` and set
  `status: "published"`.

## 3. Verify (ground truth — never skip)

- Run the checker from the repo root:

```text
node scripts/raas-link-verify.cjs <host_page> <target_url> <anchor_text> sponsored \
  --order <order_id> --out proof-<order_id>.json
```

- Exit 0 and `"status": "live"` is the only pass. Any other exit
  code means the link is not verified: fix the article and re-run.
  Never mark an order `verified` without a passing run, and never
  send a payment link for an unverified order.
- Set `status: "verified"`, `verified_at` to the proof record's
  `checked_at`, and keep the proof JSON in the LOCAL ledger only (never in
  the repo).

## 4. Deliver proof and collect payment

- Send the client the proof page link with the order details filled
  in:

```text
https://seoforge.syedsenterprises.org/raas/proof?order=<order_id>&client=<name>&host=<host_page>&href=<target_url>&anchor=<anchor_text>&rel=sponsored&checked=<checked_at>&amount=<total_usd>
```

- The proof page shows the PayPal payment link (PayPal, USD,
  business syedsinterprises@gmail.com, order ID in `custom` and
  `invoice`). Payment is due after verification, never before.
- When payment arrives, set `status: "paid"` and `paid_at`, and move
  the order from `queue` to `delivered`.

## 5. Unpaid after 7 days

- If a verified order is still unpaid 7 days after `verified_at`,
  remove the link from the article and set `status: "removed"`.
  We control the sites, so removal is real. Tell the client the
  link was removed and that it can be restored on payment.

## GPU AI worker hook

A future worker with file access to this repo and to the site repos
does steps 2–5 above. It needs: write access to the site repos (to
publish the article), this repo (for code only — order records and proof
JSON stay in the local ledger, never committed), and the order email inbox. It must not invent orders,
clients, prices, or proof records — every claim comes from an order
email and a passing `raas-link-verify.cjs` run. If the GPU is
unavailable, the queue is worked by hand; the platform does not
depend on it.

## The standalone RaaS site

The same product also lives standalone at
https://syedsenterprises.github.io/raas/ (repo
syedsenterprises/raas). This SEOForge section is the main home; the
standalone is kept in sync on copy, and its pages point here.
