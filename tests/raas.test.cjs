
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const core=require("../assets/core.js");

/* RaaS — "Pay per issue fixed": pricing, PayPal link, order validation and
   before/after verification. All pure functions in assets/core.js. */

function baseChecks(over){
  return core.healthChecks(Object.assign({
    url:"https://example.com",
    title:"A perfectly sized example title here!",
    desc:"A meta description that is long enough to pass the one hundred and twenty character minimum and stays under the one sixty maximum.",
    h1s:1, imgs:2, noAlt:0, viewport:true, psiScore:82, sfScore:87, sfGrade:"Good"
  }, over||{}));
}

test("RaaS: a clean audit has no fixable issues",()=>{
  assert.deepEqual(core.raasFixableIssues(baseChecks(), {psiScore:82, sfScore:87}), []);
});

test("RaaS: failing checks become $5 issues with stable ids",()=>{
  const issues=core.raasFixableIssues(baseChecks({title:"Short", desc:""}), {psiScore:82, sfScore:87});
  assert.equal(issues.length, 2);
  assert.deepEqual(issues.map(i=>i.id), ["title", "meta-description"]);
  for(const i of issues) assert.equal(i.priceUsd, 5);
  assert.match(issues[0].detail, /5 characters/);
});

test("RaaS: an unmeasured speed check is never charged",()=>{
  /* Both speed checks fail with a warning when nothing was measured — they
     are not issues, because there is nothing to fix until the measurement
     exists. */
  const issues=core.raasFixableIssues(baseChecks({psiScore:null, sfScore:null}), {psiScore:null, sfScore:null});
  assert.deepEqual(issues, []);
  /* The same checks failing with a real measured score ARE issues. */
  const measured=core.raasFixableIssues(baseChecks({psiScore:30, sfScore:40}), {psiScore:30, sfScore:40});
  assert.deepEqual(measured.map(i=>i.id), ["pagespeed", "speed-score"]);
});

test("RaaS: order total is exactly $5 per issue, no minimum",()=>{
  assert.equal(core.raasOrderTotal(0), 0);
  assert.equal(core.raasOrderTotal(1), 5);
  assert.equal(core.raasOrderTotal(2), 10);
  assert.equal(core.raasOrderTotal(4), 20);
  assert.equal(core.raasOrderTotal(5), 25);
  assert.equal(core.raasOrderTotal(6), 30);
  assert.equal(core.raasOrderTotal(8), 40);
  assert.equal(core.RAAS_PRICE_PER_ISSUE_USD, 5);
  assert.equal(core.RAAS_MIN_ORDER_USD, undefined);
});

test("RaaS: audit tables never split check names mid-word on phones",()=>{
  /* Regression test for the phone bug (2 Dec 2026): the shared stylesheet
     breaks table words anywhere (td{word-break:break-word}), which split
     "Mobile PageSpeed" as "PageS/peed" in the narrow Check column. The
     Fixes page must restore word-boundary wrapping for its audit tables
     and let them scroll sideways below 640px instead of squeezing. */
  const html = fs.readFileSync("fixes.html", "utf8");
  assert.ok(html.includes("#raasOut table td, #raasVerifyOut table td { word-break: normal; overflow-wrap: normal; }"),
    "fixes.html must override word-break for the audit tables");
  assert.ok(html.includes("@media (max-width: 640px) {"),
    "fixes.html must have a small-screen rule for the audit tables");
  assert.ok(html.includes("#raasOut table, #raasVerifyOut table { min-width: 540px; }"),
    "audit tables must keep a min-width below 640px so columns are not squeezed");
  assert.ok(!/Minimum order \$25 applies/.test(html), "no $25 minimum wording may remain");
  assert.ok(!/\$25 minimum/.test(html), "no $25 minimum copy may remain");
});

test("RaaS: H1 count counts only headings with content (Gap 2, 3 Dec 2026)",()=>{
  /* Regression test: an h1 with text content counts as 1 — example.com-like
     HTML (<h1>Example Domain</h1>) must count exactly one H1. An empty h1
     is not a heading; an image-only h1 (logo) still counts. Note the live
     example.com static HTML contains no <h1> at all ("Example Domain" is
     only the <title>), so a 0 count for it is correct — verified by direct
     fetch of the page, the fetch-proxy UA and the allorigins fallback. */
  const doc = (h1s) => ({querySelectorAll: (sel) => sel === "h1" ? h1s : []});
  assert.equal(core.countH1s(doc([{textContent:"Example Domain", children:[]}])), 1);
  assert.equal(core.countH1s(doc([])), 0);
  assert.equal(core.countH1s(doc([{textContent:"   ", children:[]}])), 0);
  assert.equal(core.countH1s(doc([{textContent:"", children:[{}]}])), 1);
  assert.equal(core.countH1s(doc([{textContent:"One", children:[]}, {textContent:"Two", children:[]}])), 2);
  assert.equal(core.countH1s(null), 0);
  assert.equal(core.countH1s({}), 0);
  /* The Health Check agrees: exactly one real H1 passes. */
  assert.equal(baseChecks({h1s:core.countH1s(doc([{textContent:"Example Domain", children:[]}]))}).find(c=>c.name==="Exactly one H1").pass, true);
  assert.equal(baseChecks({h1s:core.countH1s(doc([]))}).find(c=>c.name==="Exactly one H1").pass, false);
  /* The Fixes audit must use the helper, not a raw tag count. */
  const html = fs.readFileSync("fixes.html", "utf8");
  assert.ok(html.includes("SEOForgeCore.countH1s(doc)"), "fixes.html runAudit must count H1s via countH1s");
});

test("RaaS: every failing audit check shows Fail, never Check (Gap 3, 3 Dec 2026)",()=>{
  /* Regression test for the click-through finding: the short-title check
     showed "Check" while the other failing checks showed "Fail", though
     all three are offered as $5 fixes. A failing check is a failing
     check — the audit table must label it Fail. */
  const html = fs.readFileSync("fixes.html", "utf8");
  assert.ok(!html.includes("pill warn\">Check</span>"), "no failing check may be labelled Check in the audit table");
  assert.ok(html.includes("c.pass ? '<span class=\"pill ok\">Pass</span>' : '<span class=\"pill bad\">Fail</span>'"),
    "the audit table pill must be Pass for passing checks and Fail for everything else");
});

test("RaaS: order ids are SF-YYYYMMDD-XXXXXXXX (8-char CSPRNG suffix) and deterministic",()=>{
  assert.equal(core.raasOrderId(new Date("2026-12-02T10:00:00Z"), "ABCDEFGH"), "SF-20261202-ABCDEFGH");
  assert.equal(core.raasOrderId(new Date("2026-12-02T10:00:00Z"), "zz99abcd"), "SF-20261202-ZZ99ABCD");
  assert.match(core.raasOrderId(new Date("2026-12-02T10:00:00Z")), /^SF-20261202-[A-Z0-9]{8}$/);
  assert.match(core.raasRandomSuffix(), /^[A-Z0-9]{8}$/);
});

test("RaaS: PayPal link is _xclick to the right business email in USD, with IPN notify_url",()=>{
  const order={id:"SF-20261202-ABCDEFGH", totalUsd:30, site:"https://example.com", issues:[{id:"title"},{id:"meta-description"},{id:"h1"}]};
  const url=core.raasPaypalUrl(order);
  assert.ok(url.startsWith("https://www.paypal.com/cgi-bin/webscr?cmd=_xclick"), url);
  assert.ok(url.includes("business=syedsinterprises%40gmail.com"), url);
  assert.ok(url.includes("amount=30.00"), url);
  assert.ok(url.includes("currency_code=USD"), url);
  assert.ok(url.includes("custom=SF-20261202-ABCDEFGH"), url);
  /* Gap 1 (3 Dec 2026): the order id must ALSO travel in PayPal's invoice
     field, which PayPal displays on the checkout page — `custom` alone is
     invisible to the payer before login, so the payer only ever saw
     PayPal's own token. `custom` stays as is (PayPal returns it on IPN). */
  assert.ok(url.includes("invoice=SF-20261202-ABCDEFGH"), url);
  assert.ok(url.includes("item_name=" + encodeURIComponent("SEOForge fix order SF-20261202-ABCDEFGH - 3 issues for example.com")), url);
  assert.ok(url.includes("return=" + encodeURIComponent("https://seoforge.syedsenterprises.org/fixes.html?order=SF-20261202-ABCDEFGH&paid=1")), url);
  /* Security fix 2026-12-04 (M1): PayPal must send an IPN for this payment,
     so the server can verify it instead of trusting ?paid=1. */
  assert.ok(url.includes("notify_url=" + encodeURIComponent(core.RAAS_IPN_URL)), url);
  assert.equal(core.RAAS_PAYPAL_EMAIL, "syedsinterprises@gmail.com");
  assert.throws(()=>core.raasPaypalUrl({totalUsd:25}), /order id/);
  assert.throws(()=>core.raasPaypalUrl({id:"SF-20261202-ABCDEFGH", totalUsd:0}), /total above \$0/);
});

test("RaaS: a PayPal-confirmed payment only counts when it matches the order total",()=>{
  assert.deepEqual(core.raasPaymentCheck(30, {verified:true, amount_usd:30, currency:"USD", paid_at:"2026-12-04T00:00:00Z"}),
    {verified:true, amountUsd:30, matches:true, currency:"USD", paidAt:"2026-12-04T00:00:00Z", unavailable:false});
  /* Underpayment: verified by PayPal, but NOT a paid order. */
  const under = core.raasPaymentCheck(30, {verified:true, amount_usd:0.01, currency:"USD"});
  assert.equal(under.verified, true);
  assert.equal(under.matches, false);
  /* No record at all: not verified, not paid — this is what ?paid=1 alone means. */
  assert.equal(core.raasPaymentCheck(30, {verified:false}).verified, false);
  assert.equal(core.raasPaymentCheck(30, {}).verified, false);
  assert.equal(core.raasPaymentCheck(30, {verified:true, amount_usd:"15.00"}).matches, false);
});

test("RaaS: the Fixes return handler never marks an order paid from ?paid=1 alone",()=>{
  const html = fs.readFileSync("fixes.html", "utf8");
  assert.ok(html.includes("payment not yet confirmed"), "the return must say payment is not yet confirmed");
  assert.ok(html.includes("raas-payment-status"), "the return must check the server-side payment status");
  assert.ok(!/order\.status = "paid";\s*\n\s*upsertOrder\(order\);\s*\n\s*orderOut\.innerHTML = '<div class="note"><b>Payment received — thank you\./.test(html),
    "no code path may mark an order paid on the PayPal return alone");
  assert.ok(!html.includes("Payment received — thank you."), "the old self-asserted paid message must be gone");
});

test("RaaS: order validation catches a missing name, bad email, bad site and no issues",()=>{
  const good={name:"Asha", email:"asha@example.com", site:"https://example.com", issues:[{id:"title"}]};
  assert.deepEqual(core.raasValidateOrder(good), []);
  assert.ok(core.raasValidateOrder({...good, name:""}).length >= 1);
  assert.ok(core.raasValidateOrder({...good, email:"not-an-email"}).length >= 1);
  assert.ok(core.raasValidateOrder({...good, site:"javascript:alert(1)"}).length >= 1);
  assert.ok(core.raasValidateOrder({...good, issues:[]}).length >= 1);
});

test("RaaS: verification reports fixed vs still-open issues",()=>{
  const before=[{id:"title", name:"Title tag"}, {id:"meta-description", name:"Meta description"}];
  const after=baseChecks({title:"A perfectly sized example title here!", desc:""});
  const result=core.raasVerify(before, after, {psiScore:82, sfScore:87});
  assert.equal(result.fixedCount, 1);
  assert.equal(result.stillOpenCount, 1);
  assert.deepEqual(result.fixed.map(i=>i.id), ["title"]);
  assert.deepEqual(result.stillOpen.map(i=>i.id), ["meta-description"]);
  /* Everything fixed: all before-issues pass on the fresh run. */
  const allFixed=core.raasVerify(before, baseChecks(), {psiScore:82, sfScore:87});
  assert.equal(allFixed.fixedCount, 2);
  assert.equal(allFixed.stillOpenCount, 0);
});
