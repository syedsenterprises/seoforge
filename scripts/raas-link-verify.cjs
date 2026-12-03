#!/usr/bin/env node
/**
 * raas-link-verify.cjs — RaaS link verification. No dependencies, Node 18+.
 *
 * Ported from the standalone RaaS repo (verify.js). Fetches a host page
 * and confirms a link is present with the right href and anchor text.
 * Writes a JSON proof record to stdout (and to --out <file> when given).
 * Exit 0 = live, 1 = not found, 2 = fetch error.
 *
 * Usage (from the repo root):
 *   node scripts/raas-link-verify.cjs <host-page-url> <target-href> <anchor-text> [expected-rel]
 *     [--order <order-id>] [--out <file>]
 *
 * Example (live link, should exit 0):
 *   node scripts/raas-link-verify.cjs https://lookforit.xyz/tools/luma.html \
 *     https://www.krea.ai/features/ai-video-generator Krea sponsored
 *
 * The matching helpers are exported so the test suite can unit-test them;
 * running the file directly performs the check.
 */
const fs = require("fs");

function decodeEntities(s) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
function norm(s) { return decodeEntities(s).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(); }
function sameHref(a, b) {
  const t = (s) => s.replace(/\/$/, "");
  return t(a) === t(b);
}

function findLink(html, hostPage, targetHref, anchorText, expectedRel) {
  const anchorRe = /<a\s[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a\s*>/gi;
  let m;
  const wantAnchor = norm(anchorText).toLowerCase();
  while ((m = anchorRe.exec(html)) !== null) {
    const tag = m[0];
    let href;
    try { href = new URL(decodeEntities(m[1]), hostPage).href; } catch { continue; }
    const target = (() => { try { return new URL(targetHref, hostPage).href; } catch { return targetHref; } })();
    if (!sameHref(href, target)) continue;
    const text = norm(m[2]).toLowerCase();
    if (text !== wantAnchor && !text.includes(wantAnchor)) continue;
    const relMatch = tag.match(/\srel\s*=\s*["']([^"']+)["']/i);
    const rel = relMatch ? relMatch[1].trim() : null;
    if (expectedRel && !(rel && rel.toLowerCase().split(/\s+/).includes(expectedRel.toLowerCase()))) {
      return { found: false, rel };
    }
    return { found: true, rel };
  }
  return { found: false, rel: null };
}

async function main() {
  const args = process.argv.slice(2);
  const opts = { order: null, out: null };
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--order") opts.order = args[++i];
    else if (args[i] === "--out") opts.out = args[++i];
    else pos.push(args[i]);
  }
  const [hostPage, targetHref, anchorText, expectedRel] = pos;
  if (!hostPage || !targetHref || !anchorText) {
    console.error("usage: node scripts/raas-link-verify.cjs <host-page-url> <target-href> <anchor-text> [expected-rel] [--order <id>] [--out <file>]");
    process.exit(2);
  }

  const checkedAt = new Date().toISOString();
  function proof(status, extra) {
    const rec = {
      order_id: opts.order || null,
      host_page: hostPage,
      target_href: targetHref,
      anchor_text: anchorText,
      rel: extra && extra.rel !== undefined ? extra.rel : null,
      status,
      http_status: extra && extra.httpStatus !== undefined ? extra.httpStatus : null,
      checked_at: checkedAt,
    };
    const json = JSON.stringify(rec, null, 2);
    if (opts.out) fs.writeFileSync(opts.out, json + "\n");
    console.log(json);
    process.exit(status === "live" ? 0 : status === "not_found" ? 1 : 2);
  }

  let res;
  try {
    res = await fetch(hostPage, {
      headers: { "User-Agent": "Mozilla/5.0 (SEOForge RaaS link check; +https://seoforge.syedsenterprises.org/raas)" },
      redirect: "follow",
    });
  } catch (e) {
    proof("fetch_error", { httpStatus: null });
    return;
  }
  if (!res.ok) { proof("fetch_error", { httpStatus: res.status }); return; }
  const html = await res.text();
  const hit = findLink(html, hostPage, targetHref, anchorText, expectedRel);
  proof(hit.found ? "live" : "not_found", { rel: hit.rel, httpStatus: res.status });
}

if (require.main === module) {
  main();
}

module.exports = { decodeEntities, norm, sameHref, findLink };
