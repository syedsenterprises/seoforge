const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const core=require("../assets/core.js");
const verify=require("../scripts/raas-link-verify.cjs");

/* RaaS links — "Pay per live backlink" (v2.14.0): pricing, PayPal link,
   order validation, and the link checker. All pure functions in
   assets/core.js plus the exported helpers of
   scripts/raas-link-verify.cjs. This is a separate product line from
   "Pay per issue fixed" (tests/raas.test.cjs) — its prices and
   functions are asserted untouched in that file, not here. */

test("RaaS links: unit price is $30, $25 each for 5 or more",()=>{
  assert.equal(core.RAAS_LINK_PRICE_USD, 30);
  assert.equal(core.RAAS_LINK_BULK_PRICE_USD, 25);
  assert.equal(core.RAAS_LINK_BULK_MIN, 5);
  assert.equal(core.raasLinkUnitPrice(0), 30);
  assert.equal(core.raasLinkUnitPrice(1), 30);
  assert.equal(core.raasLinkUnitPrice(4), 30);
  assert.equal(core.raasLinkUnitPrice(5), 25);
  assert.equal(core.raasLinkUnitPrice(10), 25);
});

test("RaaS links: order total is unit price times links, no minimum",()=>{
  assert.equal(core.raasLinkOrderTotal(0), 0);
  assert.equal(core.raasLinkOrderTotal(1), 30);
  assert.equal(core.raasLinkOrderTotal(2), 60);
  assert.equal(core.raasLinkOrderTotal(4), 120);
  assert.equal(core.raasLinkOrderTotal(5), 125);
  assert.equal(core.raasLinkOrderTotal(10), 250);
});

test("RaaS links: order ids are RAAS-YYYYMMDD-XXXXXXXX (8-char CSPRNG suffix) and deterministic",()=>{
  assert.equal(core.raasLinkOrderId(new Date("2026-12-04T10:00:00Z"), "ab12cd34"), "RAAS-20261204-AB12CD34");
  assert.equal(core.raasLinkOrderId(new Date("2026-12-04T10:00:00Z"), "zz99yy88"), "RAAS-20261204-ZZ99YY88");
  assert.match(core.raasLinkOrderId(new Date("2026-12-04T10:00:00Z")), /^RAAS-20261204-[A-Z0-9]{8}$/);
});

test("RaaS links: PayPal link is _xclick to the right business email in USD, order id in custom and invoice",()=>{
  const order={id:"RAAS-20261204-AB12CD34", totalUsd:60, linkCount:2, hostPage:"https://lookforit.xyz/tools/luma.html"};
  const url=core.raasLinkPaypalUrl(order);
  assert.ok(url.startsWith("https://www.paypal.com/cgi-bin/webscr?cmd=_xclick"), url);
  assert.ok(url.includes("business=syedsinterprises%40gmail.com"), url);
  assert.ok(url.includes("amount=60.00"), url);
  assert.ok(url.includes("currency_code=USD"), url);
  assert.ok(url.includes("custom=RAAS-20261204-AB12CD34"), url);
  assert.ok(url.includes("invoice=RAAS-20261204-AB12CD34"), url);
  assert.ok(url.includes("item_name=" + encodeURIComponent("RaaS live backlink order RAAS-20261204-AB12CD34 - 2 links on lookforit.xyz")), url);
  assert.ok(url.includes("return=" + encodeURIComponent("https://seoforge.syedsenterprises.org/raas/proof?order=RAAS-20261204-AB12CD34&paid=1")), url);
  assert.ok(url.includes("cancel_return=" + encodeURIComponent("https://seoforge.syedsenterprises.org/raas/proof?order=RAAS-20261204-AB12CD34")), url);
  /* Security fix 2026-12-04 (M1): PayPal must send an IPN for this payment. */
  assert.ok(url.includes("notify_url=" + encodeURIComponent(core.RAAS_IPN_URL)), url);
  assert.equal(core.RAAS_PAYPAL_EMAIL, "syedsinterprises@gmail.com");
  assert.throws(()=>core.raasLinkPaypalUrl({totalUsd:30}), /order id/);
  assert.throws(()=>core.raasLinkPaypalUrl({id:"RAAS-20261204-AB12CD34", totalUsd:0}), /total above \$0/);
});

test("RaaS links: order validation catches a missing name, bad email, bad site, bad count, bad URL and bad anchor",()=>{
  const good={name:"Asha", email:"asha@example.com", site:"lookforit.xyz", links:1, targetUrl:"https://example.com/page", anchor:"Example"};
  assert.deepEqual(core.raasLinkValidateOrder(good), []);
  assert.ok(core.raasLinkValidateOrder({...good, name:""}).length >= 1);
  assert.ok(core.raasLinkValidateOrder({...good, email:"not-an-email"}).length >= 1);
  assert.ok(core.raasLinkValidateOrder({...good, site:"example.com"}).length >= 1);
  assert.ok(core.raasLinkValidateOrder({...good, links:0}).length >= 1);
  assert.ok(core.raasLinkValidateOrder({...good, links:11}).length >= 1);
  assert.ok(core.raasLinkValidateOrder({...good, targetUrl:"javascript:alert(1)"}).length >= 1);
  assert.ok(core.raasLinkValidateOrder({...good, anchor:""}).length >= 1);
  assert.ok(core.raasLinkValidateOrder({...good, anchor:"x".repeat(81)}).length >= 1);
  /* "any" is a valid site choice (best fit). */
  assert.deepEqual(core.raasLinkValidateOrder({...good, site:"any"}), []);
});

test("RaaS links: link matcher finds the right href and anchor, and reports rel",()=>{
  const html='<p>See <a href="https://www.krea.ai/features/ai-video-generator" rel="sponsored">Krea</a> for video.</p>'
    + '<p>Also <a href="https://example.com/other">Krea</a> is not the link.</p>';
  const hit=verify.findLink(html, "https://lookforit.xyz/tools/luma.html", "https://www.krea.ai/features/ai-video-generator", "Krea", "sponsored");
  assert.deepEqual(hit, {found:true, rel:"sponsored"});
  /* Wrong anchor: not the link. */
  assert.equal(verify.findLink(html, "https://lookforit.xyz/tools/luma.html", "https://www.krea.ai/features/ai-video-generator", "Nope", "sponsored").found, false);
  /* Wrong href: not the link. */
  assert.equal(verify.findLink(html, "https://lookforit.xyz/tools/luma.html", "https://example.com/nope", "Krea").found, false);
  /* Right href and anchor but wrong rel: found is false, rel is reported. */
  const wrongRel=verify.findLink(html, "https://lookforit.xyz/tools/luma.html", "https://www.krea.ai/features/ai-video-generator", "Krea", "dofollow");
  assert.equal(wrongRel.found, false);
  assert.equal(wrongRel.rel, "sponsored");
  /* Trailing slash on the target is tolerated. */
  assert.equal(verify.findLink(html, "https://lookforit.xyz/tools/luma.html", "https://www.krea.ai/features/ai-video-generator/", "Krea").found, true);
  /* A relative href on the host page resolves against it. */
  const relHtml='<a href="/tools/luma.html">Luma page</a>';
  assert.equal(verify.findLink(relHtml, "https://lookforit.xyz/", "https://lookforit.xyz/tools/luma.html", "Luma page").found, true);
  assert.equal(verify.sameHref("https://example.com/a/", "https://example.com/a"), true);
  assert.equal(verify.norm("  Krea&nbsp; <b>AI</b> "), "Krea&nbsp; AI");
});

test("RaaS links: the section pages are removed (2026-12-28, RaaS is dead)",()=>{
  for (const p of ["raas/index.html","raas/order.html","raas/proof.html"])
    assert.ok(!fs.existsSync(p), p + " must not exist");
  assert.ok(!fs.existsSync("raas/orders.json"), "raas/orders.json must not be committed to the repo");
  const gitignore = fs.readFileSync(".gitignore", "utf8");
  assert.ok(gitignore.includes("raas/orders.json"), ".gitignore must keep order records out of the repo");
  for (const p of ["fixes.html","studio.html","privacy.html","terms.html","guides/index.html","llms.txt"]) {
    const body=fs.readFileSync(p,"utf8");
    assert.ok(!body.includes('href="./raas') && !body.includes('href="../raas') && !body.includes("seoforge.syedsenterprises.org/raas"), p + " must not link to /raas");
  }
});

test("RaaS links: the landing no longer promotes RaaS (removed 2026-12-28, RaaS is dead)",()=>{
  const landing=fs.readFileSync("index.html", "utf8");
  assert.ok(!landing.includes('<a href="./raas/">RaaS</a>'), "the header nav does not link to RaaS");
  const raasRows=(landing.match(/href="\.\/raas\/"/g) || []).length;
  assert.equal(raasRows, 0, "no links to ./raas/ on the landing, got " + raasRows);
  assert.ok(!landing.includes("Buy a live link"), "the tools row offer is gone");
  /* No new signup/login CTA was added: the counts stay at 4 create-account
     and 1 sign-in. */
  assert.equal((landing.match(/Create free account/g) || []).length, 3);
  assert.equal((landing.match(/Create a free account/g) || []).length, 1);
  assert.equal((landing.match(/href="\.\/app#auth=signin"/g) || []).length, 1);
});

test("RaaS links: the sitemap no longer lists the section",()=>{
  const sitemap=fs.readFileSync("sitemap.xml", "utf8");
  assert.ok(!sitemap.includes("/raas"), "sitemap must not list /raas URLs");
});
