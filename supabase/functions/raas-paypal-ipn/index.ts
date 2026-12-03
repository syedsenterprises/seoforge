import {env,optEnv,db} from "../_shared/http.js";
/* RaaS PayPal IPN listener (security fix 2026-12-04, M1).
 *
 * The Fixes (/fixes) and links (/raas) checkouts are plain PayPal _xclick
 * links, so the amount in the URL is editable in the browser and the
 * ?paid=1 return proves nothing. This listener is the server-side proof:
 * PayPal POSTs an Instant Payment Notification here (notify_url is in the
 * payment URL, so no PayPal dashboard change is needed) and this function
 *   1. asks PayPal itself whether the notification is genuine
 *      (cmd=_notify-validate postback — the only IPN verification PayPal
 *      offers; a forged POST can never pass it),
 *   2. checks payment_status=Completed, txn_type=web_accept, currency USD,
 *      receiver = the RaaS PayPal address, and a sane invoice (order id),
 *   3. records the verified payment in raas_payments, which the
 *      raas-payment-status function reads for the Fixes/proof pages.
 * Until this function is deployed and database/security-fixes-2026-12-04.sql
 * is applied, no RaaS payment verifies — the pages say "not yet confirmed"
 * instead of marking orders paid. See docs/raas-paypal-verification.md for
 * the exact deploy + dashboard steps (2 minutes, no code changes).
 *
 * IPN is form-encoded, not JSON, and PayPal sends no Origin header, so this
 * function does NOT use the shared serve() helper (JSON body + origin
 * allowlist). It always answers 200: a non-200 makes PayPal retry for days,
 * and an invalid notification is a dead end, not a retryable error. */
const IPN_URLS={
  live:"https://ipnpb.paypal.com/cgi-bin/webscr",
  sandbox:"https://ipnpb.sandbox.paypal.com/cgi-bin/webscr",
};
function ok(data){ return new Response(JSON.stringify(data),{status:200,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}}); }
Deno.serve(async req=>{
  try{
    if(req.method!=="POST") return new Response(JSON.stringify({error:"Method not allowed"}),{status:405,headers:{"Content-Type":"application/json"}});
    const raw=await req.text();
    if(!raw || raw.length>64000) return ok({received:false,error:"Empty IPN"});
    const mode=env("PAYPAL_MODE")==="live" ? "live" : "sandbox";
    /* Step 1: PayPal verifies its own notification. */
    let verdict="";
    try{
      const res=await fetch(IPN_URLS[mode],{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"cmd=_notify-validate&"+raw,signal:AbortSignal.timeout(20000)});
      verdict=(await res.text()).trim();
    }catch(e){ return ok({received:false,error:"PayPal verification unreachable"}); }
    if(verdict!=="VERIFIED") return ok({received:false,error:"IPN not verified by PayPal"});
    /* Step 2: the notification is genuinely from PayPal — now check it is
       a completed _xclick payment to us, for a real order id. */
    const p=new URLSearchParams(raw);
    const receiver=String(p.get("receiver_email")||"").toLowerCase();
    const expected=(optEnv("RAAS_PAYPAL_EMAIL")||"syedsinterprises@gmail.com").toLowerCase();
    if(receiver!==expected) return ok({received:false,error:"Receiver mismatch"});
    if(String(p.get("payment_status")||"")!=="Completed") return ok({received:false,error:"Payment not completed"});
    if(String(p.get("txn_type")||"")!=="web_accept") return ok({received:false,error:"Not a one-off checkout payment"});
    if(String(p.get("mc_currency")||"")!=="USD") return ok({received:false,error:"RaaS payments must be USD"});
    const amount=Number(p.get("mc_gross"));
    if(!isFinite(amount) || amount<=0) return ok({received:false,error:"Invalid amount"});
    const orderId=String(p.get("invoice")||p.get("custom")||"");
    if(!/^(SF|RAAS)-\d{8}-[A-Z0-9]{4,8}$/.test(orderId)) return ok({received:false,error:"Invalid invoice"});
    const txnId=String(p.get("txn_id")||"");
    if(!txnId) return ok({received:false,error:"Missing transaction id"});
    /* Step 3: record the verified payment. One row per order id; a repeat
       IPN for the same order updates the row (idempotent). */
    await db("raas_payments?on_conflict=order_id","POST",{
      order_id:orderId, txn_id:txnId, amount_usd:amount, currency:"USD",
      payer_email:String(p.get("payer_email")||""), payment_status:"completed",
      verified_at:new Date().toISOString(),
    });
    return ok({received:true,order_id:orderId,amount_usd:amount});
  }catch(e){
    return ok({received:false,error:String((e&&e.message)||e).slice(0,200)});
  }
});
