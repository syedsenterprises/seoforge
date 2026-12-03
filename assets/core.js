/* Pure, dependency-free validation shared by the UI and regression tests. */
(function (root) {
  "use strict";
  function normaliseSite(input) {
    let value = String(input || "").trim();
    if (!value || /[\u0000-\u0020]/.test(value)) return "";
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//i.test(value)) return "";
    if (!/^https?:\/\//i.test(value)) value = "https://" + value;
    try {
      const u = new URL(value);
      if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || !u.hostname) return "";
      return u.href.replace(/\/+$/, "");
    } catch { return ""; }
  }
  function normHost(input) {
    const url = normaliseSite(input);
    return url ? new URL(url).hostname.toLowerCase().replace(/^www\./, "") : "";
  }
  function csvCell(value) {
    let s = String(value == null ? "" : value);
    if (/^[\s\u0000-\u001f]*[=+@-]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  /* Accent (v2.11.0 theme adaptivity): one validated accent colour drives
     the whole design through the --accent custom property (--teal is kept
     as an alias so older code reading it still sees the same value).
     resolveAccent is the single validator: anything that is not a 6-digit
     hex colour falls back to the default violet #6d28d9, so a stored or
     imported value can never inject CSS. applyAccent writes both
     properties on a root element (document.documentElement in the app and
     on the landing) — the landing reads the same stored preferences, so
     both pages always agree. */
  const DEFAULT_ACCENT = "#6d28d9";
  function resolveAccent(value) {
    return /^#[0-9a-f]{6}$/i.test(value || "") ? String(value).toLowerCase() : DEFAULT_ACCENT;
  }
  /* Luminance guard (F1): a light accent makes white-on-accent text
     invisible (white #ffffff measured 1.00:1, yellow #ffff00 1.07:1 in the
     browser). Every accent surface that carries text therefore uses
     --accent-on: whichever of white (#ffffff) and dark ink (#111827) has the
     higher WCAG contrast against the accent — white for violet/purple/black,
     dark ink for white/yellow/orange (#ea580c: white 3.56:1, dark 4.98:1).
     --accent-dark / --accent-ink are the accent darkened (light theme) or
     lightened (dark theme) until they reach 4.5:1 against the card
     background, so score numbers, prices and links stay readable when the
     accent itself is too light to print in. */
  function hexRgb(hex){
    const h = resolveAccent(hex);
    return [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)];
  }
  function relLuminance(hex){
    const f = v => { v/=255; return v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); };
    const rgb = typeof hex === "string" ? hexRgb(hex) : hex;
    return 0.2126*f(rgb[0]) + 0.7152*f(rgb[1]) + 0.0722*f(rgb[2]);
  }
  function contrastRatioHex(fg, bg){
    const a = relLuminance(fg), b = relLuminance(bg);
    return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
  }
  function rgbToHex(rgb){
    return "#" + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2,"0")).join("");
  }
  function accentOn(accent){
    const a = resolveAccent(accent);
    return contrastRatioHex("#ffffff", a) >= contrastRatioHex("#111827", a) ? "#ffffff" : "#111827";
  }
  function accentIsLight(accent){ return accentOn(resolveAccent(accent)) === "#111827"; }
  /* Darken (light theme) or lighten (dark theme) the accent until it reads
     at 4.5:1 against the card background; an already-readable accent is
     returned unchanged. */
  function accentReadableOn(accent, theme){
    const a = resolveAccent(accent);
    const dark = theme === "dark";
    const bg = dark ? "#1e293b" : "#ffffff";
    if(contrastRatioHex(a, bg) >= 4.5) return a;
    const rgb = hexRgb(a);
    for(let step=1; step<=20; step++){
      const t = step/20;
      const mixed = dark ? rgb.map(v => v + (255-v)*t) : rgb.map(v => v*(1-t));
      const cand = rgbToHex(mixed);
      if(contrastRatioHex(cand, bg) >= 4.5) return cand;
    }
    return dark ? "#ffffff" : "#111827";
  }
  function accentProperties(accent, theme) {
    const a = resolveAccent(accent);
    const readable = accentReadableOn(a, theme);
    return { "--accent": a, "--teal": a, "--accent-on": accentOn(a), "--accent-dark": readable, "--accent-ink": readable };
  }
  function applyAccent(root, accent, theme) {
    const a = resolveAccent(accent);
    const t = theme || (root && root.dataset && root.dataset.theme) || (root && typeof root.getAttribute === "function" ? root.getAttribute("data-theme") : null) || "light";
    const props = accentProperties(a, t);
    try {
      const style = root && root.style;
      if (style && typeof style.setProperty === "function") {
        Object.keys(props).forEach(k => style.setProperty(k, props[k]));
      }
    } catch (e) { /* a root without a style object: nothing to paint */ }
    return a;
  }
  /* Dynamic favicon: the tab icon is the same magnifier+S mark as
     favicon.svg, drawn in the current accent so it follows the colour
     picker. faviconSvgDataUrl builds a data: URL (the # in the hex must
     be percent-encoded, which encodeURIComponent does); applyFavicon
     rewrites the href of the page's SVG icon link(s) and leaves the
     .ico alternate and the apple-touch-icon alone. The static favicon.svg
     stays as the fallback for browsers that ignore the update and for
     direct loads. With no accent given, applyFavicon reuses the one the
     pre-paint bootstrap already resolved onto the page, so call sites
     never duplicate the preferences lookup. */
  function faviconSvg(accent){
    const a = resolveAccent(accent);
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
      + '<circle cx="28" cy="28" r="14" fill="none" stroke="' + a + '" stroke-width="6"/>'
      + '<line x1="38" y1="38" x2="50" y2="50" stroke="' + a + '" stroke-width="6" stroke-linecap="round"/>'
      + '<text x="28" y="36" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="800" fill="' + a + '" text-anchor="middle">S</text>'
      + '</svg>';
  }
  function faviconSvgDataUrl(accent){
    return "data:image/svg+xml," + encodeURIComponent(faviconSvg(accent));
  }
  function applyFavicon(doc, accent){
    const d = doc || (typeof document !== "undefined" ? document : null);
    if(!d) return "";
    let a = resolveAccent(accent);
    if(accent == null){
      try{
        const view = d.defaultView;
        const cs = view && typeof view.getComputedStyle === "function" ? view.getComputedStyle(d.documentElement) : null;
        const v = cs && typeof cs.getPropertyValue === "function" ? cs.getPropertyValue("--accent") : "";
        if(v) a = resolveAccent(String(v).trim());
      }catch(e){}
    }
    const url = faviconSvgDataUrl(a);
    let links = [];
    try{ links = d.querySelectorAll ? Array.prototype.slice.call(d.querySelectorAll('link[rel="icon"][type="image/svg+xml"]')) : []; }catch(e){ links = []; }
    if(!links.length){
      try{ links = d.querySelectorAll ? Array.prototype.slice.call(d.querySelectorAll('link[rel="icon"]')) : []; }catch(e){ links = []; }
    }
    links.forEach(function(l){ try{ l.href = url; }catch(e){} });
    return links.length ? a : "";
  }
  function validatePreferences(value) {
    const v = value && typeof value === "object" ? value : {};
    return {
      theme: ["system", "light", "dark"].includes(v.theme) ? v.theme : "light",
      accent: resolveAccent(v.accent),
      density: v.density === "compact" ? "compact" : "comfortable",
      brand: String(v.brand || "SEOForge").trim().slice(0, 60) || "SEOForge",
      defaultSite: normaliseSite(v.defaultSite),
      strategy: v.strategy === "desktop" ? "desktop" : "mobile"
    };
  }
  /* SEOForge Speed Score (v2.11.0): the same pure scoring the app uses, shared
     here so the landing hero widget measures a site exactly the way the app
     does — one source of truth, no drift. 6 weighted metrics, grades
     Excellent ≥90 / Good ≥70 / Needs work ≥50 / Poor <50. */
  function extractSpeedMetrics(doc, text, timings){
    const q = s => { try{ return Array.prototype.slice.call(doc.querySelectorAll(s)); }catch(e){ return []; } };
    const headScripts = q("head script[src]").filter(function(x){ return x.getAttribute("async")==null && x.getAttribute("defer")==null; });
    const headStyles = q("head link[rel=\"stylesheet\"]").filter(function(x){ const m=(x.getAttribute("media")||"").toLowerCase(); return m!=="print" && x.getAttribute("disabled")==null; });
    const imgs = q("img");
    const raster = imgs.filter(function(i){ return /\.(jpe?g|png|gif|bmp|webp|avif)(\?|#|$)/i.test(i.getAttribute("src")||""); });
    const modern = raster.filter(function(i){ return /\.(webp|avif)(\?|#|$)/i.test(i.getAttribute("src")||""); });
    const sized = imgs.filter(function(i){ return (i.getAttribute("width")||"").trim() && (i.getAttribute("height")||"").trim(); });
    const resources = q("script[src]").length + q("link[rel=\"stylesheet\"]").length + q("link[rel=\"preload\"]").length + imgs.length + q("source[src]").length;
    return {
      ttfbMs: (timings&&timings.ttfbMs!=null)?timings.ttfbMs:null,
      bytes: (timings&&timings.bytes!=null)?timings.bytes:null,
      textBytes: new TextEncoder().encode(text||"").length,
      blocking: headScripts.length + headStyles.length,
      compressed: (timings&&timings.compressed!==undefined)?timings.compressed:null,
      encoding: (timings&&timings.headers&&timings.headers.encoding)||"",
      cache: (timings&&timings.headers&&timings.headers.cache)||"",
      imgs: imgs.length, sized: sized.length, raster: raster.length, modern: modern.length,
      resources: resources
    };
  }
  function scoreSpeedMetrics(m){
    const rows = [];
    /* A metric with nothing to measure is N/A, not full marks: it is
       excluded from the total and the score is rescaled to 100 over the
       applicable metrics only (earned / applicable-max * 100). A page with
       no images used to score a perfect 15/15 on Images; a page with only
       vector images scored 8/8 on the format half. Both now read N/A. */
    const add = function(name, pts, max, detail, na){
      if(na){ rows.push({name:name, pts:null, max:max, detail:detail, na:true}); return; }
      rows.push({name:name, pts:pts, max:max, detail:detail});
    };
    const addImageRow = function(pts, max, detail, na){
      rows.push({name:"Images", pts:na?null:pts, max:max, detail:detail, na:!!na});
    };
    if(m.ttfbMs==null){ add("Server response (TTFB)", 0, 25, "Not measured — the page came through a free proxy fallback, which hides timing."); }
    else if(m.ttfbMs<=200){ add("Server response (TTFB)", 25, 25, m.ttfbMs + " ms — fast."); }
    else if(m.ttfbMs<=400){ add("Server response (TTFB)", 20, 25, m.ttfbMs + " ms."); }
    else if(m.ttfbMs<=800){ add("Server response (TTFB)", 12, 25, m.ttfbMs + " ms — slow server response."); }
    else if(m.ttfbMs<=1500){ add("Server response (TTFB)", 6, 25, m.ttfbMs + " ms — very slow server response."); }
    else { add("Server response (TTFB)", 0, 25, m.ttfbMs + " ms — the server is the bottleneck."); }
    const kb = Math.round(((m.bytes!=null?m.bytes:m.textBytes)||0)/1024);
    if(kb<=100){ add("HTML page weight", 15, 15, kb + " KB."); }
    else if(kb<=250){ add("HTML page weight", 11, 15, kb + " KB."); }
    else if(kb<=500){ add("HTML page weight", 7, 15, kb + " KB — heavy page."); }
    else if(kb<=1024){ add("HTML page weight", 3, 15, kb + " KB — very heavy page."); }
    else { add("HTML page weight", 0, 15, kb + " KB — the HTML alone is over 1 MB."); }
    const b = m.blocking;
    if(b===0){ add("Render-blocking resources", 20, 20, "None in the page head."); }
    else if(b<=3){ add("Render-blocking resources", 15, 20, b + " blocking script(s)/stylesheet(s) in the head."); }
    else if(b<=6){ add("Render-blocking resources", 10, 20, b + " blocking — defer or async scripts, inline critical CSS."); }
    else if(b<=10){ add("Render-blocking resources", 5, 20, b + " blocking — the browser waits on these before showing anything."); }
    else { add("Render-blocking resources", 0, 20, b + " blocking — the browser waits on these before showing anything."); }
    const enc = (m.encoding||"").toLowerCase();
    if(m.compressed===true){ add("Compression", 8, 8, "Compressed in transfer — the server shrinks the page before sending it."); }
    else if(m.compressed===false){ add("Compression", 0, 8, "No compression — enable gzip or Brotli to shrink the page."); }
    else if(/gzip|br|deflate|zstd/.test(enc)){ add("Compression", 8, 8, "Served compressed (" + enc.split(",")[0].trim() + ")."); }
    /* Unmeasured means zero — the same rule as an unmeasured TTFB. The old
       code awarded 4/8 here, so most free-proxy audits (which never carry
       timing data) got four unearned points in the headline score. */
    else { add("Compression", 0, 8, "Compression could not be verified — the server sent no content length to compare. No points awarded."); }
    const cache = m.cache||"";
    const mm = /max-age\s*=\s*(\d+)/i.exec(cache);
    if(/immutable/i.test(cache) || (mm && +mm[1] >= 86400)){ add("Caching", 7, 7, "Long cache lifetime set."); }
    else if(mm){ add("Caching", 3, 7, "Cache lifetime is only " + mm[1] + "s — raise it for repeat visits."); }
    else { add("Caching", 0, 7, "No cache lifetime set — repeat visitors re-download everything."); }
    if(!m.imgs){ addImageRow(0, 15, "No images on the page — not applicable (excluded from the total).", true); }
    else{
      const dimPts = Math.round(7 * m.sized / m.imgs);
      /* No raster images (all vector/icon): there is no photo format to
         measure, so the format half is not applicable — the Images row is
         scored out of 7 (dimensions only) and the format half is excluded,
         not awarded 8/8. */
      if(m.raster){
        const fmtPts = Math.round(8 * m.modern / m.raster);
        addImageRow(dimPts + fmtPts, 15, m.imgs + " image(s): " + m.sized + " have width+height set, " + m.modern + " of " + m.raster + " photos use a modern format (WebP/AVIF).");
      }else{
        addImageRow(dimPts, 7, m.imgs + " image(s): " + m.sized + " have width+height set. Format: not applicable — no photos, only vector/icon images (no format conversion needed).");
      }
    }
    const r = m.resources;
    if(r<=20){ add("Requests on the page", 10, 10, r + " files referenced."); }
    else if(r<=40){ add("Requests on the page", 7, 10, r + " files referenced."); }
    else if(r<=60){ add("Requests on the page", 4, 10, r + " files referenced — each one is a round trip."); }
    else { add("Requests on the page", 0, 10, r + " files referenced — combine or lazy-load where possible."); }
    const applicable = rows.filter(x => !x.na);
    const earned = applicable.reduce((a,x) => a + x.pts, 0);
    const maxTotal = applicable.reduce((a,x) => a + x.max, 0);
    const score = maxTotal ? Math.round(earned / maxTotal * 100) : 0;
    const grade = score>=90 ? "Excellent" : score>=70 ? "Good" : score>=50 ? "Needs work" : "Poor";
    return {score:score, grade:grade, rows:rows};
  }
  /* Count real H1 headings on a parsed page. An <h1> counts only when it
     has text content or element content (e.g. a logo image) — an empty
     <h1></h1> is not a heading and must not satisfy "Exactly one H1".
     Pure over the parsed doc, so it is unit testable with a stub doc.
     (Verified 3 Dec 2026: the live example.com static HTML contains no
     <h1> at all — "Example Domain" is only the <title> — so an audit
     reporting 0 H1 tags for it is correct; the count itself was never
     wrong, it was just untestable and counted empty h1s as headings.) */
  function countH1s(doc){
    if(!doc || typeof doc.querySelectorAll !== "function") return 0;
    var all = doc.querySelectorAll("h1"), n = 0;
    for(var i=0;i<all.length;i++){
      var el = all[i];
      var text = String((el && el.textContent) || "").trim();
      var hasKids = !!(el && el.children && el.children.length);
      if(text || hasKids) n++;
    }
    return n;
  }
  /* The 8 Health Check rules as pure data: given a page's real values, return
     the 8 checks with pass/warn/detail. The app and the landing hero widget
     both use this, so the free hero audit and the in-app Health Check can
     never disagree. Input: {url, title, desc, h1s, imgs, noAlt, viewport,
     psiScore, psiErr, sfScore, sfGrade}. */
  function healthChecks(input){
    const v = input || {};
    const url = String(v.url||"");
    const title = String(v.title||"");
    const desc = String(v.desc||"");
    const h1s = v.h1s||0, imgs = v.imgs||0, noAlt = v.noAlt||0;
    const viewport = !!v.viewport;
    const psiScore = v.psiScore, psiErr = v.psiErr||"PageSpeed error";
    const sfScore = v.sfScore, sfGrade = v.sfGrade||"";
    const checks = [];
    /* HTTPS is judged on the FINAL URL after redirects, not the input URL:
       a site that 301s https://… → http://… used to score "HTTPS: Pass".
       Callers pass finalUrl when they know it (runPSI returns it); without
       one the input URL is the only evidence and is used as before. */
    const finalUrl = String(v.finalUrl||"") || url;
    const httpsPass = finalUrl.indexOf("https://")===0;
    const downgraded = url.indexOf("https://")===0 && !httpsPass;
    checks.push({ name:"HTTPS", pass: httpsPass, warn:false, detail: httpsPass ? "Served over HTTPS." : downgraded ? "Started as HTTPS but redirected to plain HTTP — the final page is served over HTTP." : "Served over plain HTTP — switch to HTTPS." });
    checks.push({ name:"Title tag", pass: title.length >= 30 && title.length <= 60, warn: title.length > 0 && (title.length < 30 || title.length > 60), detail: title ? '"' + title + '" — ' + title.length + ' characters (ideal 30–60).' : "No title tag found." });
    checks.push({ name:"Meta description", pass: desc.length >= 120 && desc.length <= 160, warn: desc.length > 0, detail: desc ? desc.length + ' characters (ideal 120–160).' : "No meta description — Google will pick its own snippet." });
    checks.push({ name:"Exactly one H1", pass: h1s === 1, warn:false, detail: h1s + " H1 tag(s) on the page." });
    checks.push({ name:"Image alt text", pass: imgs === 0 || noAlt === 0, warn: noAlt > 0 && noAlt < imgs, detail: imgs ? noAlt + " of " + imgs + " images have no alt text." : "No images on the page." });
    checks.push({ name:"Viewport meta tag", pass: viewport, warn:false, detail: viewport ? "Viewport tag present — the page can scale on phones." : "No viewport tag — the page may not display properly on phones." });
    checks.push({ name:"Mobile PageSpeed ≥ 50", pass: psiScore!=null && psiScore >= 50, warn: psiScore==null, detail: psiScore==null ? "Could not check — " + psiErr : "Mobile performance score " + psiScore + "/100." });
    /* Speed Score row: sfScore may be missing if a caller passes no score
       (the hero and the app always pass one) — never print "undefined/100"
       as a failing check; say honestly it could not be measured. */
    checks.push(sfScore==null
      ? { name:"SEOForge Speed Score", pass:false, warn:true, detail:"Speed Score could not be measured for this page." }
      : { name:"SEOForge Speed Score", pass: sfScore >= 70, warn: sfScore >= 50 && sfScore < 70, detail: sfScore + "/100 — " + sfGrade + " (our own measurement — breakdown below)." });
    return checks;
  }
  /* Content Helper (v2.14.0): the pre-publish on-page checklist as pure data.
     Same shape as healthChecks — an array of {name, pass, warn, detail} —
     so the Brief tab and the Studio Editor score a page the same way. No
     0–100 "SEO score" is ever invented: each item is pass/fail with the
     evidence shown. Input: {title, desc, h1s, h2s, h1Text, words,
     internalLinks, images, noAlt, hasJsonLd, term, first100, termCount}.
     A missing value is "not measured", never a zero. */
  function scoreContent(input){
    const v = input || {};
    const title = String(v.title||"");
    const desc = String(v.desc||"");
    const h1s = v.h1s||0, h2s = v.h2s||0;
    const h1Text = String(v.h1Text||"");
    const words = v.words||0;
    const internalLinks = v.internalLinks||0;
    const images = v.images||0, noAlt = v.noAlt||0;
    const hasJsonLd = !!v.hasJsonLd;
    const term = String(v.term||"").trim();
    const first100 = String(v.first100||"");
    const termCount = (v.termCount==null ? null : +v.termCount);
    const lower = s => String(s||"").toLowerCase();
    const hasTerm = s => term ? lower(s).indexOf(lower(term)) !== -1 : false;
    const checks = [];
    if(!title) checks.push({name:"Title tag", pass:false, warn:false, detail:"No title tag found."});
    else{
      const inRange = title.length>=30 && title.length<=60;
      const ok = inRange && (!term || hasTerm(title));
      checks.push({name:"Title tag", pass:ok, warn:!ok, detail:'"' + title + '" — ' + title.length + ' characters (ideal 30–60)' + (term ? (hasTerm(title) ? ", contains the target term." : ", target term missing.") : ", no target term entered — length only.")});
    }
    if(!desc) checks.push({name:"Meta description", pass:false, warn:false, detail:"No meta description — Google will pick its own snippet."});
    else{
      const inRange = desc.length>=120 && desc.length<=160;
      const ok = inRange && (!term || hasTerm(desc));
      checks.push({name:"Meta description", pass:ok, warn:!ok, detail:desc.length + ' characters (ideal 120–160)' + (term ? (hasTerm(desc) ? ", contains the target term." : ", target term missing.") : ", no target term entered — length only.")});
    }
    const h1Ok = h1s===1 && h2s>=2 && (!term || !h1Text || hasTerm(h1Text));
    checks.push({name:"Headings", pass:h1Ok, warn:!h1Ok && (h1s>0 || h2s>0), detail:h1s + " H1 tag(s), " + h2s + " H2 tag(s) — one H1 and H2s outlining the sub-topics is the bar" + (term ? (h1Text ? (hasTerm(h1Text) ? ", H1 contains the target term." : ", H1 does not contain the target term.") : ", H1 text not supplied — term check skipped.") : ".")});
    const wordsOk = words>=1800;
    checks.push({name:"Word count", pass:wordsOk, warn:!wordsOk && words>=500, detail:words.toLocaleString("en-GB") + " words (long-form bar 1,800 — adjust the bar to your site if short pages are the norm)."});
    checks.push({name:"Internal links", pass:internalLinks>=2, warn:internalLinks===1, detail:internalLinks + " internal link(s) found (2+ recommended)."});
    checks.push({name:"Image alt text", pass:images===0 || noAlt===0, warn:noAlt>0 && noAlt<images, detail:images ? noAlt + " of " + images + " images have no alt text." : "No images on the page."});
    if(!term) checks.push({name:"Target term placement", pass:false, warn:true, detail:"No target term entered — enter one to check placement and density."});
    else{
      const inFirst = hasTerm(first100);
      const density = (termCount!=null && words>0) ? termCount/words*100 : null;
      const ok = inFirst && density!=null && density<2;
      checks.push({name:"Target term placement", pass:ok, warn:!ok && inFirst, detail:"Term “" + term + "” " + (inFirst ? "appears in the first 100 words" : "is not in the first 100 words") + (density==null ? "; density not measured (no term count supplied)." : "; density " + density.toFixed(2) + "% (under 2% is the bar).")});
    }
    checks.push({name:"Structured data", pass:hasJsonLd, warn:!hasJsonLd, detail:hasJsonLd ? "JSON-LD block present." : "No JSON-LD block found — add Article/FAQPage schema where it fits."});
    return checks;
  }
  /* Brand Monitor (v2.14.0): build an Ahrefs Brand Radar prompt set from
     fixed templates filled with the brand + topic phrases. Pure — no
     network. Returns [prompt, location, tags][] (header "prompt,location,
     tags" is added by the caller when downloading). ~40 prompts with 3
     topics; fewer with fewer topics; duplicates are removed. */
  function buildBrandPrompts(brand, topics){
    const b = String(brand||"").trim().slice(0,120);
    if(!b) return [];
    const slug = s => String(s||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,80) || "brand";
    const bSlug = slug(b);
    const list = (Array.isArray(topics) ? topics : []).map(t => String(t||"").trim()).filter(Boolean).slice(0,3);
    const tops = list.length ? list : [b];
    const rows = [];
    const add = (prompt, tags) => { const p = String(prompt).trim(); if(p && !rows.some(r => r[0].toLowerCase()===p.toLowerCase())) rows.push([p, "us", tags]); };
    add("What is " + b + "?", bSlug + ", brand");
    add("Who built " + b + "?", bSlug + ", brand");
    add(b + " reviews", bSlug + ", brand");
    add(b + " pricing", bSlug + ", brand");
    add(b + " alternatives", bSlug + ", brand");
    tops.forEach(t => {
      add("What is the best " + t + " tool?", slug(t) + ", " + bSlug);
      add("How does " + t + " work?", slug(t) + ", " + bSlug);
      add("What is " + t + "?", slug(t) + ", " + bSlug);
      add("Best " + t + " tools for beginners?", slug(t) + ", " + bSlug);
      add("How to get started with " + t + "?", slug(t) + ", " + bSlug);
    });
    const t1 = tops[0];
    add(b + " vs competitors", bSlug + ", comparison");
    add("Best alternative to " + b + "?", bSlug + ", comparison");
    add("What is the best " + t1 + " platform?", slug(t1) + ", " + bSlug);
    add("Top " + t1 + " tools compared", slug(t1) + ", " + bSlug);
    add("Is " + b + " worth it?", bSlug + ", comparison");
    add("How does " + b + " compare to other " + t1 + " tools?", slug(t1) + ", " + bSlug);
    tops.forEach(t => {
      add("How to use " + b + " for " + t + "?", slug(t) + ", " + bSlug);
      add("How to set up " + b + " for " + t + "?", slug(t) + ", " + bSlug);
      add(b + " tutorial for " + t, slug(t) + ", " + bSlug);
    });
    add("How to use " + b + "?", bSlug + ", how-to");
    add(b + " tutorial", bSlug + ", how-to");
    add(b + " features", bSlug + ", how-to");
    add("What does " + b + " do?", bSlug + ", how-to");
    add("Who uses " + b + "?", bSlug + ", how-to");
    return rows;
  }
  /* RaaS — "Pay per issue fixed" (v2.14.0): the client pays per SEO issue
     fixed, verified by re-running the Health Check. Pure functions so the
     pricing, PayPal link, order validation and before/after verification
     are unit-tested and the Fixes page script stays thin. Prices are the
     launch prices: $5 per issue, no minimum order. No other prices exist
     on this page. */
  const RAAS_PRICE_PER_ISSUE_USD = 5;
  const RAAS_PAYPAL_EMAIL = "syedsinterprises@gmail.com";
  const RAAS_PAYPAL_URL = "https://www.paypal.com/cgi-bin/webscr";
  /* RaaS payment verification (security fix 2026-12-04, M1): PayPal sends an
     Instant Payment Notification to this URL for every _xclick payment, so a
     payment can be confirmed server-side instead of trusting the ?paid=1
     return. The IPN listener is supabase/functions/raas-paypal-ipn/; the
     status endpoint is supabase/functions/raas-payment-status/. Until the
     IPN listener is deployed and the SQL migration applied, no payment is
     verified — the pages say so plainly instead of marking orders paid. */
  const RAAS_IPN_URL = "https://mzbesucdnjecinkdawzy.supabase.co/functions/v1/raas-paypal-ipn";
  const RAAS_PAYMENT_STATUS_URL = "https://mzbesucdnjecinkdawzy.supabase.co/functions/v1/raas-payment-status";
  const RAAS_SITE_URL = "https://seoforge.syedsenterprises.org";
  const RAAS_CHECK_IDS = {
    "HTTPS": "https",
    "Title tag": "title",
    "Meta description": "meta-description",
    "Exactly one H1": "h1",
    "Image alt text": "image-alt",
    "Viewport meta tag": "viewport",
    "Mobile PageSpeed ≥ 50": "pagespeed",
    "SEOForge Speed Score": "speed-score"
  };
  function raasIssueId(name){
    const n = String(name || "").trim();
    if (RAAS_CHECK_IDS[n]) return RAAS_CHECK_IDS[n];
    return n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "issue";
  }
  /* A failing Health Check is a fixable issue, except a speed check that
     could not be measured at all (PageSpeed or Speed Score with no score):
     there is nothing to fix until the measurement exists, so it is never
     charged. `measured` carries the raw scores ({psiScore, sfScore}) the
     caller already has from the audit run. */
  function raasFixableIssues(checks, measured){
    const m = measured || {};
    const list = Array.isArray(checks) ? checks : [];
    return list.filter(function(c){
      if (!c || c.pass) return false;
      if (c.name === "Mobile PageSpeed ≥ 50" && (m.psiScore == null)) return false;
      if (c.name === "SEOForge Speed Score" && (m.sfScore == null)) return false;
      return true;
    }).map(function(c){
      return { id: raasIssueId(c.name), name: c.name, detail: String(c.detail || ""), priceUsd: RAAS_PRICE_PER_ISSUE_USD };
    });
  }
  function raasOrderTotal(issueCount){
    const n = Math.floor(+issueCount || 0);
    if (n <= 0) return 0;
    return n * RAAS_PRICE_PER_ISSUE_USD;
  }
  /* Order id: SF-YYYYMMDD-XXXXXXXX (UTC date, 8 chars from a CSPRNG).
     The old 4-digit suffix had ~10k possibilities per day and made a
     fabricated ?order=…&paid=1 URL trivially plausible-looking (L3). The
     random part is injected as an 8-char string so tests can pin it; a
     short/ missing value is replaced with a fresh random suffix. */
  function raasRandomSuffix(){
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let out = "";
    try{
      const g = (typeof crypto !== "undefined" && crypto.getRandomValues)
        ? crypto.getRandomValues(new Uint8Array(8)) : null;
      if(g){ for(let i=0;i<8;i++) out += chars[g[i] % chars.length]; return out; }
    }catch(e){ /* fall through to Math.random below */ }
    for(let i=0;i<8;i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }
  function raasOrderId(date, rand){
    let d = date ? new Date(date) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    const y = d.getUTCFullYear();
    const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    let code = String(rand == null ? "" : rand).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (code.length < 8) code = raasRandomSuffix();
    return "SF-" + y + mo + day + "-" + code;
  }
  /* Compare a PayPal-confirmed payment (from raas-payment-status) with the
     amount the order actually costs. A verified payment of the wrong amount
     is NOT a paid order — it is an underpayment the seller must see. */
  function raasPaymentCheck(expectedTotalUsd, verified){
    const v = verified || {};
    const amount = +v.amount_usd;
    const ok = v.verified === true && isFinite(amount) && amount > 0;
    return {
      verified: ok,
      amountUsd: ok ? amount : null,
      matches: ok && Math.abs(amount - (+expectedTotalUsd || 0)) < 0.005,
      currency: String(v.currency || "USD"),
      paidAt: v.paid_at || null,
      unavailable: !!v.unavailable
    };
  }
  function raasPaypalUrl(order){
    const o = order || {};
    const id = String(o.id || "");
    const total = +o.totalUsd;
    if (!id || !isFinite(total) || total <= 0) throw new Error("raasPaypalUrl needs an order id and a total above $0");
    const host = normHost(o.site);
    const count = Array.isArray(o.issues) ? o.issues.length : (+o.issueCount || 0);
    const item = "SEOForge fix order " + id + " - " + count + " issue" + (count === 1 ? "" : "s") + (host ? " for " + host : "");
    const ret = RAAS_SITE_URL + "/fixes.html?order=" + encodeURIComponent(id) + "&paid=1";
    const cancel = RAAS_SITE_URL + "/fixes.html?order=" + encodeURIComponent(id);
    /* The order id travels in `custom` (kept: PayPal returns it on IPN) AND
       in `invoice`, which PayPal displays on the checkout page — before the
       fix the payer only ever saw PayPal's own token, so a paying client
       had no visible link between the payment and their order. `notify_url`
       tells PayPal where to send the IPN for this payment (security fix
       2026-12-04, M1): the IPN listener verifies the payment server-side.
       NOTE: the `amount` in this URL is still what the buyer's browser
       sends — PayPal charges it as given. The amount is NOT trusted on
       return: the order is marked paid only when the IPN listener has
       recorded a matching PayPal-confirmed payment (see fixes.html). */
    return RAAS_PAYPAL_URL + "?cmd=_xclick"
      + "&business=" + encodeURIComponent(RAAS_PAYPAL_EMAIL)
      + "&item_name=" + encodeURIComponent(item)
      + "&amount=" + total.toFixed(2)
      + "&currency_code=USD"
      + "&custom=" + encodeURIComponent(id)
      + "&invoice=" + encodeURIComponent(id)
      + "&notify_url=" + encodeURIComponent(RAAS_IPN_URL)
      + "&return=" + encodeURIComponent(ret)
      + "&cancel_return=" + encodeURIComponent(cancel);
  }
  function raasValidateOrder(order){
    const o = order || {};
    const errors = [];
    const name = String(o.name || "").trim();
    if (name.length < 2 || name.length > 80) errors.push("Enter your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(o.email || "").trim())) errors.push("Enter a valid email address.");
    if (!normaliseSite(o.site)) errors.push("Enter a valid site URL.");
    if (!Array.isArray(o.issues) || o.issues.length === 0) errors.push("Select at least one issue to fix.");
    return errors;
  }
  /* Before/after verification: given the issues an order was placed for and
     a fresh Health Check run, report which issues now pass (fixed) and
     which are still failing. `measured` is the fresh run's raw scores. */
  function raasVerify(beforeIssues, afterChecks, measured){
    const before = Array.isArray(beforeIssues) ? beforeIssues : [];
    const stillOpen = raasFixableIssues(afterChecks, measured);
    const openIds = {};
    stillOpen.forEach(function(i){ openIds[i.id] = true; });
    const fixed = before.filter(function(i){ return !openIds[i.id]; });
    const still = before.filter(function(i){ return openIds[i.id]; });
    return { fixed: fixed, stillOpen: still, fixedCount: fixed.length, stillOpenCount: still.length };
  }
  /* RaaS links — "Pay per live backlink": the client pays per live link
     on one of our own sites, verified live, pay after verification only.
     Pure functions so the pricing, PayPal link and order validation are
     unit-tested and the RaaS pages stay thin. Prices are the launch
     prices: $30 per link, $25 each for 5 or more. This is a separate
     product line from "Pay per issue fixed" above — its functions and
     prices are untouched. */
  const RAAS_LINK_PRICE_USD = 30;
  const RAAS_LINK_BULK_PRICE_USD = 25;
  const RAAS_LINK_BULK_MIN = 5;
  const RAAS_LINK_SITES = ["lookforit.xyz", "estatepath.online", "syedsenterprises.org", "any"];
  function raasLinkUnitPrice(linkCount){
    const n = Math.floor(+linkCount || 0);
    return n >= RAAS_LINK_BULK_MIN ? RAAS_LINK_BULK_PRICE_USD : RAAS_LINK_PRICE_USD;
  }
  function raasLinkOrderTotal(linkCount){
    const n = Math.floor(+linkCount || 0);
    if (n <= 0) return 0;
    return n * raasLinkUnitPrice(n);
  }
  /* Order id: RAAS-YYYYMMDD-XXXXXXXX (UTC date, 8 chars from a CSPRNG).
     Same L3 fix as raasOrderId: the old 4-char code had ~1.7M possibilities
     and was trivially guessable. The random part is injected as an 8-char
     string so tests can pin it; a short/missing value is replaced with a
     fresh random suffix. */
  function raasLinkOrderId(date, rand){
    let d = date ? new Date(date) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    const y = d.getUTCFullYear();
    const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    let code = String(rand == null ? "" : rand).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (code.length < 8) code = raasRandomSuffix();
    return "RAAS-" + y + mo + day + "-" + code;
  }
  function raasLinkPaypalUrl(order){
    const o = order || {};
    const id = String(o.id || "");
    const total = +o.totalUsd;
    if (!id || !isFinite(total) || total <= 0) throw new Error("raasLinkPaypalUrl needs an order id and a total above $0");
    const n = Math.floor(+o.linkCount || 0);
    const host = normHost(o.hostPage) || normHost(o.site) || "";
    const item = "RaaS live backlink order " + id + " - " + (n > 0 ? n + " link" + (n === 1 ? "" : "s") : "link") + (host ? " on " + host : "");
    const ret = RAAS_SITE_URL + "/raas/proof?order=" + encodeURIComponent(id) + "&paid=1";
    const cancel = RAAS_SITE_URL + "/raas/proof?order=" + encodeURIComponent(id);
    /* Same pattern as raasPaypalUrl (fixes): the order id travels in
       `custom` (PayPal returns it on IPN) AND in `invoice`, which PayPal
       displays on the checkout page. `notify_url` points at the IPN
       listener (M1) and the `amount` here is not trusted on return — the
       order counts as paid only when the IPN listener has recorded a
       PayPal-confirmed payment for it (see raas/proof.html). */
    return RAAS_PAYPAL_URL + "?cmd=_xclick"
      + "&business=" + encodeURIComponent(RAAS_PAYPAL_EMAIL)
      + "&item_name=" + encodeURIComponent(item)
      + "&amount=" + total.toFixed(2)
      + "&currency_code=USD"
      + "&custom=" + encodeURIComponent(id)
      + "&invoice=" + encodeURIComponent(id)
      + "&notify_url=" + encodeURIComponent(RAAS_IPN_URL)
      + "&return=" + encodeURIComponent(ret)
      + "&cancel_return=" + encodeURIComponent(cancel);
  }
  function raasLinkValidateOrder(order){
    const o = order || {};
    const errors = [];
    const name = String(o.name || "").trim();
    if (name.length < 2 || name.length > 80) errors.push("Enter your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(o.email || "").trim())) errors.push("Enter a valid email address.");
    if (!RAAS_LINK_SITES.includes(String(o.site || "").trim())) errors.push("Pick a site for the link.");
    const n = Math.floor(+o.links || 0);
    if (n < 1 || n > 10) errors.push("Order between 1 and 10 links.");
    if (!normaliseSite(o.targetUrl)) errors.push("Enter a valid target URL.");
    const anchor = String(o.anchor || "").trim();
    if (anchor.length < 1 || anchor.length > 80) errors.push("Enter anchor text (up to 80 characters).");
    return errors;
  }
  const api = { normaliseSite, normHost, csvCell, validatePreferences, resolveAccent, accentProperties, applyAccent, faviconSvg, faviconSvgDataUrl, applyFavicon, accentOn, accentIsLight, accentReadableOn, relLuminance, contrastRatioHex, extractSpeedMetrics, scoreSpeedMetrics, countH1s, healthChecks, scoreContent, buildBrandPrompts, raasFixableIssues, raasOrderTotal, raasOrderId, raasRandomSuffix, raasPaymentCheck, raasPaypalUrl, raasValidateOrder, raasVerify, RAAS_PRICE_PER_ISSUE_USD, RAAS_PAYPAL_EMAIL, RAAS_IPN_URL, RAAS_PAYMENT_STATUS_URL, raasLinkUnitPrice, raasLinkOrderTotal, raasLinkOrderId, raasLinkPaypalUrl, raasLinkValidateOrder, RAAS_LINK_PRICE_USD, RAAS_LINK_BULK_PRICE_USD, RAAS_LINK_BULK_MIN, RAAS_LINK_SITES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SEOForgeCore = api;
})(globalThis);
