
const defaults={APP_ORIGINS:"https://seoforge.syedsenterprises.org,https://syedsenterprises.github.io",GOOGLE_CLIENT_ID:"158848063786-cmdknljpjj6po7j2uc4r26dp31qm4nek.apps.googleusercontent.com",GOOGLE_REDIRECT_URI:"https://seoforge.syedsenterprises.org/",BILLING_ENABLED:"false"};
export function env(name){ const value=Deno.env.get(name)||defaults[name]; if(!value) throw new Error("Missing server configuration: "+name); return value; }
/* Optional secret: returns "" instead of throwing when unset. Use for plan
   IDs and APP_URL, which have legitimate unset states (a plan not yet created,
   a legacy-only config). Never use for required credentials. */
export function optEnv(name){ try{ return env(name); }catch(e){ return ""; } }
export function json(data,status=200,origin=""){
  return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Access-Control-Allow-Origin":origin,"Vary":"Origin","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS"}});
}
export function originFor(req){
  const origin=req.headers.get("origin")||"";
  const allowed=env("APP_ORIGINS").split(",").map(s=>s.trim());
  if(origin && !allowed.includes(origin)) throw new Error("Origin not allowed");
  return origin;
}
export async function request(url,options={}){
  const res=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});
  const data=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error("Upstream request failed ("+res.status+")");
  return data;
}
export function serviceKey(){
  /* Platform-provided default secret first: Supabase injects the new secret
     key as SUPABASE_SECRET_KEYS {"default": "sb_secret_…"} (and, on some
     projects, SUPABASE_SECRET_KEY). The legacy SUPABASE_SERVICE_ROLE_KEY
     JWT is the last resort — the dashboard rejects SUPABASE_ custom secret
     names, so no custom secret can ever supply it; this function must work
     with what the platform provides, and fail with a clear error otherwise. */
  try { const keys=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}"); if(keys.default) return keys.default; } catch {}
  const single = Deno.env.get("SUPABASE_SECRET_KEY");
  if(single) return single;
  try { return env("SUPABASE_SERVICE_ROLE_KEY"); }
  catch(e){ throw new Error("Missing server configuration: no platform-provided Supabase secret key is available (SUPABASE_SECRET_KEYS / SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY)"); }
}
export async function db(path,method="GET",body){
  const key=serviceKey();
  return request(env("SUPABASE_URL")+"/rest/v1/"+path,{
    method,headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json",Prefer:"return=representation,resolution=merge-duplicates"},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
}
export async function authenticate(req){
  const token=req.headers.get("authorization")||"";
  if(!/^Bearer .+/.test(token)) throw new Error("Authentication required");
  const user=await request(env("SUPABASE_URL")+"/auth/v1/user",{headers:{Authorization:token,apikey:serviceKey()}});
  if(!user.id) throw new Error("Authentication required");
  return user;
}
export async function body(req){
  const raw=await req.text();
  if(raw.length>64000) throw new Error("Request too large");
  return JSON.parse(raw);
}
/* --- Security fixes 2026-12-04 (M5/L1) -------------------------------- */
/* Private/reserved address test, shared by the DNS check below. Covers
   RFC-1918, loopback, link-local, CGNAT (100.64/10), benchmarking
   (198.18/15), 0/8, IPv6 loopback/link-local/ULA and IPv4-mapped IPv6. */
export function ipIsPrivate(addr){
  let a=String(addr||"").toLowerCase();
  if(a.startsWith("[") && a.endsWith("]")) a=a.slice(1,-1); /* bracketed IPv6 literal */
  /* IPv6 literals only (contain ":") — the fc/fd test must never run on a
     DNS hostname, or ordinary names such as fc2.com would be blocked. */
  if(a.includes(":")){
    if(a==="::1" || a.startsWith("fe80:") || a.startsWith("fec0:") || a.startsWith("fc") || a.startsWith("fd")) return true;
    if(a.startsWith("::ffff:")){
      const rest=a.slice(7);
      if(rest.includes(".")) return ipv4IsPrivate(rest.split(".").map(Number));
      const parts=rest.split(":").filter(Boolean);
      if(parts.length===2){
        const hi=parseInt(parts[0],16), lo=parseInt(parts[1],16);
        if(!isNaN(hi) && !isNaN(lo)) return ipv4IsPrivate([(hi>>8)&255, hi&255, (lo>>8)&255, lo&255]);
      }
      return true; /* unparseable mapped address: block defensively */
    }
    return false; /* other IPv6: global unicast */
  }
  if(!/^(\d{1,3}\.){3}\d{1,3}$/.test(a)) return false; /* a DNS name, not an IP */
  return ipv4IsPrivate(a.split(".").map(Number));
}
function ipv4IsPrivate(p){
  if(p.some(n=>!isFinite(n) || n<0 || n>255)) return true;
  if(p[0]===10 || p[0]===127 || p[0]===0) return true;
  if(p[0]===172 && p[1]>=16 && p[1]<=31) return true;
  if(p[0]===192 && p[1]===168) return true;
  if(p[0]===169 && p[1]===254) return true;
  if(p[0]===100 && p[1]>=64 && p[1]<=127) return true; /* CGNAT */
  if(p[0]===198 && (p[1]===18 || p[1]===19)) return true; /* benchmarking */
  if(p[0]===192 && p[1]===0 && p[2]===0) return true; /* 192.0.0.0/24 */
  return false;
}
/* DNS-rebinding guard (M5): validate the RESOLVED address(es) of a
   hostname, not just the hostname string — a public-looking DNS name that
   resolves to a private IP must never be fetched. Callers still run their
   string checks first (literal IPs, localhost); this runs after them and
   before every fetch, including redirect hops.
   Returns {dnsChecked:true} when at least one address was resolved and
   all of them are public, {dnsChecked:false} when DNS resolution is not
   available in this runtime (then the string checks are the only defence
   — the case in unit tests, where Deno.resolveDns does not exist).
   Throws on a private resolved address, on a name that resolves to
   nothing, and on an unresolvable name (a fetch would fail anyway). */
export async function assertPublicResolvedHost(hostname){
  const h=String(hostname||"").toLowerCase();
  if(!h) throw new Error("Enter a valid URL");
  if(ipIsPrivate(h)) throw new Error("Private addresses are not allowed");
  if(/^(\d{1,3}\.){3}\d{1,3}$/.test(h) || h.includes(":")) return {dnsChecked:true}; /* literal IP already validated */
  const d=typeof Deno!=="undefined" ? Deno : null;
  if(!d || typeof d.resolveDns!=="function") return {dnsChecked:false};
  let addrs=[];
  for(const type of ["A","AAAA"]){
    try{ const r=await d.resolveDns(h,type); if(Array.isArray(r)) addrs=addrs.concat(r); }catch(e){ /* NXDOMAIN etc: handled below */ }
  }
  if(!addrs.length) throw new Error("Could not resolve host "+h);
  for(const ip of addrs){
    if(ipIsPrivate(String(ip))) throw new Error("Private addresses are not allowed");
  }
  return {dnsChecked:true};
}
/* Per-IP rate limiting for the anonymous edge functions (L1): the caller's
   IP is SHA-256-hashed (never stored raw) and counted per minute in the
   api_ip_rate_limits table via claim_ip_request (see
   database/security-fixes-2026-12-04.sql). Best-effort by design: if the
   table/RPC is not applied yet (or the IP cannot be read), the request
   proceeds — a missing migration must never break the free tools. Only an
   explicit over-limit answer throws. */
export async function checkIpRateLimit(req, action, limit){
  try{
    const fwd=req.headers.get("x-forwarded-for")||req.headers.get("cf-connecting-ip")||"";
    const ip=fwd.split(",")[0].trim();
    if(!ip) return;
    const hashBuf=await crypto.subtle.digest("SHA-256", new TextEncoder().encode("seoforge-ip-rl:"+ip));
    const hash=Array.from(new Uint8Array(hashBuf)).map(b=>b.toString(16).padStart(2,"0")).join("");
    const ok=await db("rpc/claim_ip_request","POST",{p_ip_hash:hash,p_action:action,p_limit:limit});
    if(!ok) throw new Error("Too many requests from this address. Try again in a minute.");
  }catch(e){
    if(/Too many requests/.test(String((e&&e.message)||e))) throw e;
    /* missing table, no crypto, no service key in tests: rate limiting is
       best-effort — the request proceeds and the miss is not fatal. */
  }
}
export function serve(handler){
  Deno.serve(async req=>{
    let origin="";
    try{
      origin=originFor(req);
      if(req.method==="OPTIONS") return json({},200,origin);
      if(req.method!=="POST") return json({error:"Method not allowed"},405,origin);
      return json(await handler(req),200,origin);
    }catch(e){
      const message=String(e.message||e);
      const auth=/Authentication required/.test(message);
      return json({error:message},auth?401:400,origin);
    }
  });
}
