
import {env,db,body,serve} from "../_shared/http.js";
import {paypal,verifiedSubscription,planToTier} from "../_shared/paypal.js";
serve(async req=>{
  const event=await body(req);
  const headers=["paypal-auth-algo","paypal-cert-url","paypal-transmission-id","paypal-transmission-sig","paypal-transmission-time"];
  if(headers.some(h=>!req.headers.get(h))) throw new Error("Missing PayPal signature");
  const verification=await paypal("/v1/notifications/verify-webhook-signature","POST",{
    auth_algo:req.headers.get(headers[0]),cert_url:req.headers.get(headers[1]),transmission_id:req.headers.get(headers[2]),transmission_sig:req.headers.get(headers[3]),transmission_time:req.headers.get(headers[4]),webhook_id:env("PAYPAL_WEBHOOK_ID"),webhook_event:event
  });
  if(verification.verification_status!=="SUCCESS") throw new Error("Invalid PayPal signature");
  /* RaaS _xclick payments (M1, 2026-12-04): a completed one-off sale for a
     Fixes (/fixes) or links (/raas) order arrives here as
     PAYMENT.SALE.COMPLETED when the webhook is subscribed to it in the
     PayPal dashboard (see docs/raas-paypal-verification.md). The invoice
     is the order id and the amount is what PayPal actually charged — the
     record lands in raas_payments, which raas-payment-status reads. The
     primary path is the IPN listener (notify_url is in the payment URL, no
     dashboard change needed); this is the fallback for webhooks. */
  if(event.event_type==="PAYMENT.SALE.COMPLETED"){
    const r=event.resource||{};
    if(r.state!=="completed") return {ignored:true};
    const orderId=String(r.invoice_number||r.custom||"");
    if(!/^(SF|RAAS)-\d{8}-[A-Z0-9]{4,8}$/.test(orderId)) throw new Error("Invalid RaaS invoice");
    const amount=Number(r.amount?.total);
    if(!isFinite(amount) || amount<=0) throw new Error("Invalid sale amount");
    if(String(r.amount?.currency||"USD")!=="USD") throw new Error("RaaS payments must be USD");
    await db("raas_payments?on_conflict=order_id","POST",{order_id:orderId,txn_id:String(r.id||""),amount_usd:amount,currency:"USD",payer_email:String(r.payer?.email||""),payment_status:"completed",verified_at:new Date().toISOString()});
    return {received:true};
  }
  if(!/^BILLING\.SUBSCRIPTION\./.test(event.event_type||"")) return {ignored:true};
  const id=event.resource?.id;
  if(!/^I-[A-Z0-9]+$/.test(id||"")) throw new Error("Invalid subscription ID");
  // Fetch authoritative current state; event delivery order is not authoritative.
  const subscription=await paypal("/v1/billing/subscriptions/"+id);
  const rows=await db("billing_subscriptions?subscription_id=eq."+id);
  if(!rows.length) throw new Error("Subscription is not bound to an account");
  const plan=verifiedSubscription(subscription,planToTier(),rows[0].user_id);
  await db("rpc/apply_billing_event","POST",{p_event_id:event.id,p_subscription_id:id,p_plan:plan,p_status:subscription.status,p_time:subscription.update_time||subscription.create_time});
  return {received:true};
});
