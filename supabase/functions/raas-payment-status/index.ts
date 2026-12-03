import {body,serve,db,checkIpRateLimit} from "../_shared/http.js";
/* RaaS payment status (security fix 2026-12-04, M1).
 *
 * Anonymous POST {order_id} -> whether PayPal has confirmed a payment for
 * that order. The answer comes ONLY from the raas_payments table, which is
 * written solely by the IPN listener (raas-paypal-ipn) and the PayPal
 * webhook (PAYMENT.SALE.COMPLETED) — both of which verify with PayPal
 * before writing. Nothing the browser sends can make this say verified:
 * there is no ?paid=1 here. Only the order id, amount, currency and
 * confirmation time are returned — never the payer's email.
 *
 * If the table is not applied yet (database/security-fixes-2026-12-04.sql),
 * the answer is {verified:false, unavailable:true} so the pages show
 * "payment not yet confirmed" instead of breaking. */
serve(async req=>{
  await checkIpRateLimit(req,"raas-payment-status",30);
  const input=await body(req);
  const orderId=String(input.order_id||"");
  if(!/^(SF|RAAS)-\d{8}-[A-Z0-9]{4,8}$/.test(orderId)) throw new Error("Invalid order id");
  let rows=[];
  try{
    rows=await db("raas_payments?select=order_id,amount_usd,currency,verified_at&order_id=eq."+encodeURIComponent(orderId));
  }catch(e){
    return {verified:false,unavailable:true};
  }
  const r=Array.isArray(rows) ? rows[0] : null;
  if(!r) return {verified:false};
  return {verified:true,order_id:r.order_id,amount_usd:Number(r.amount_usd),currency:r.currency||"USD",paid_at:r.verified_at};
});
