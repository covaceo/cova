import assert from 'node:assert/strict';
import test,{mock} from 'node:test';
import Stripe from 'stripe';
import deleteAccount from '../api/account/delete.js';
import {LIVE_PRO,billingConfig,assertBillingOwner,createBillingService} from '../api/_lib/billing.js';
import {createBillingStore} from '../api/_lib/billing-store.js';
import {resolveBillingPlan} from '../api/_lib/billing-runtime.js';
const OWNER='11111111-1111-4111-8111-111111111111';
const env={COVA_BILLING_MODE:'live',COVA_BILLING_LIVE_ENABLED:'true',VERCEL_ENV:'production',STRIPE_SECRET_KEY:'sk_live_fixture_only',STRIPE_ACCOUNT_ID:'acct_fixture',STRIPE_PRO_PRICE_ID:LIVE_PRO.original,STRIPE_PORTAL_CONFIGURATION_ID:'bpc_fixture',COVA_BILLING_ORIGIN:'https://covadesk.com',STRIPE_WEBHOOK_SECRET:'whsec_fixture_only'};
test('live billing requires an explicit production activation, live key and canonical origin at $10',()=>{
 const config=billingConfig(env);assert.equal(config.mode,'live');assert.equal(config.amount,1000);assert.doesNotThrow(()=>assertBillingOwner(config,OWNER));
 for(const overrides of [{COVA_BILLING_LIVE_ENABLED:''},{VERCEL_ENV:'preview'},{VERCEL_TARGET_ENV:'preview'},{STRIPE_SECRET_KEY:'sk_test_fixture_only'},{COVA_BILLING_ORIGIN:'https://preview.example.test'},{COVA_BILLING_ORIGIN:'https://covadesk.com/path'},{STRIPE_WEBHOOK_SECRET:''}])assert.throws(()=>billingConfig({...env,...overrides}));
 assert.throws(()=>assertBillingOwner(config,''));assert.equal(billingConfig({}),null);
});
test('live paid entitlements resolve from a separate owner-bound durable namespace',async()=>{
 const keys=[],row={ownerId:OWNER,customerId:'cus_fixture',verifiedAt:Date.now(),state:{plan:'pro',paidUntil:new Date(Date.now()+3600000).toISOString()}};
 const command=async args=>{keys.push(args[1]);return JSON.stringify(row);};
 assert.equal(await resolveBillingPlan({id:OWNER,plan:'free'},{env,command}),'pro');assert.match(keys[0],/^cova:billing:v1:live:/);
 row.state.paidUntil=new Date(1).toISOString();assert.equal(await resolveBillingPlan({id:OWNER,plan:'free'},{env,command}),'free');
 row.ownerId='22222222-2222-4222-8222-222222222222';await assert.rejects(()=>resolveBillingPlan({id:OWNER,plan:'free'},{env,command}),/ownership/);
 await createBillingStore({...billingConfig(env),mode:'sandbox'},{command}).read(OWNER);assert.match(keys.at(-1),/^cova:billing:v1:sandbox:/);
});
test('live linked accounts cannot bypass deletion protection merely because they are not sandbox allowlisted',async()=>{
 const originalEnv={...process.env},originalFetch=globalThis.fetch;let deleted=false;
 const row={ownerId:OWNER,customerId:'cus_fixture',verifiedAt:Date.now(),state:{plan:'free'}};
 try{
  Object.assign(process.env,env,{SUPABASE_URL:'https://fixture.supabase.test',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',KV_REST_API_URL:'https://fixture.upstash.io',KV_REST_API_TOKEN:'fixture'});
  mock.method(Stripe.resources.Accounts.prototype,'retrieve',async()=>({id:'acct_fixture',charges_enabled:true}));
  globalThis.fetch=async(url,options={})=>{
   if(String(url).includes('fixture.upstash.io')){const [op]=JSON.parse(options.body);return Response.json({result:op==='GET'?JSON.stringify(row):op==='SET'?'OK':1});}
   if(options.method==='DELETE')deleted=true;
   return Response.json({id:OWNER,email:'fixture@example.invalid',app_metadata:{}});
  };
  const res={statusCode:200,setHeader(){},status(n){this.statusCode=n;return this;},json(value){this.body=value;return this;}};
  await deleteAccount({method:'DELETE',headers:{authorization:'Bearer fixture'},url:'/api/account/delete'},res);
  assert.equal(res.statusCode,409);assert.equal(deleted,false);
 }finally{process.env=originalEnv;globalThis.fetch=originalFetch;mock.restoreAll();}
});
function fixture(){
 const rows=new Map(),calls=[],sessions=new Map();let sub=null;
 const customer={id:'cus_fixture',livemode:true,metadata:{cova_user_id:OWNER}};
 const account={id:'acct_fixture',charges_enabled:true};
 const price={id:LIVE_PRO.monthly,product:LIVE_PRO.product,livemode:true,active:true,unit_amount:1000,currency:'usd',recurring:{interval:'month',interval_count:1}};
 const stripe={accounts:{retrieve:async()=>account},customers:{create:async(p)=>{calls.push(['customer',p]);return customer;},retrieve:async()=>customer},prices:{retrieve:async()=>price},subscriptions:{list:async()=>({data:sub?[sub]:[],has_more:false})},invoices:{retrieve:async()=>sub.latest_invoice},checkout:{sessions:{create:async(p)=>{calls.push(['checkout',p]);const s={id:'cs_live_fixture',customer:customer.id,mode:'subscription',client_reference_id:OWNER,line_items:{has_more:false,data:p.line_items},amount_total:1000,currency:'usd',livemode:true,status:'open',url:'https://checkout.stripe.com/c/pay/cs_live_fixture'};sessions.set(s.id,s);return s;},retrieve:async id=>sessions.get(id)}},billingPortal:{sessions:{create:async p=>{calls.push(['portal',p]);return {url:'https://billing.stripe.com/p/session/live_fixture'};}}}};
 const store={rows,read:async id=>rows.get(id),ownerForCustomer:async id=>[...rows].find(([,v])=>v.customerId===id)?.[0],withOwner:async(owner,run)=>{const row=structuredClone(rows.get(owner)||{ownerId:owner});return run(row,async()=>rows.set(owner,structuredClone(row)));}};
 return {stripe,store,calls,account,price,customer,setSub(value){sub=value;}};
}
test('manual Pro is explicitly distinguished from paid subscription access',async()=>{
 const f=fixture(),service=createBillingService({config:billingConfig(env),stripe:f.stripe,store:f.store});
 const state=await service.status({id:OWNER,plan:'pro'});
 assert.equal(state.accessSource,'included','manual grants need an explicit source to survive paid-period expiry');
 assert.equal(state.hasSubscription,false);assert.equal(state.paidUntil,null);assert.equal(state.plan,'pro');
 assert.equal((await service.status({id:OWNER,plan:'free'})).accessSource,'free');
});
test('live checkout enforces the approved price, account readiness and provider mode; paid lifecycle stays owner-bound',async()=>{
 const f=fixture(),service=createBillingService({config:billingConfig(env),stripe:f.stripe,store:f.store});
 await service.checkout({id:OWNER,email:'fixture@example.invalid'});
 const params=f.calls.find(c=>c[0]==='checkout')[1];assert.deepEqual(params.line_items,[{price:LIVE_PRO.monthly,quantity:1}]);assert.equal(params.success_url,'https://covadesk.com/?billing=returned#dashboard');assert.equal(params.subscription_data.metadata.cova_environment,'live');assert.equal(f.calls[0][1].metadata.cova_environment,'live');
 let state=await service.status({id:OWNER});assert.equal(state.amount,1000);assert.equal(state.mode,'live');assert.equal(state.plan,'free');
 const sub={id:'sub_fixture',customer:'cus_fixture',livemode:true,status:'active',items:{data:[{price:{id:LIVE_PRO.monthly},quantity:1}]},latest_invoice:{id:'in_fixture',livemode:true,customer:'cus_fixture',status:'paid',lines:{has_more:false,data:[{quantity:1,price:LIVE_PRO.monthly,subscription:'sub_fixture',period:{end:Math.floor(Date.now()/1000)+3600}}]}}};
 f.setSub(sub);assert.equal((await service.status({id:OWNER})).plan,'pro');await assert.rejects(()=>service.checkout({id:OWNER}),e=>e.statusCode===409);
 await assert.rejects(()=>service.assertDeletable({id:OWNER}),e=>e.statusCode===409);
 const event={id:'evt_live_fixture',type:'invoice.paid',livemode:true,data:{object:{customer:'cus_fixture'}}};
 sub.status='canceled';await service.webhook(event);assert.equal(f.store.rows.get(OWNER).state.plan,'free');await service.webhook(event);assert.equal(f.store.rows.get(OWNER).state.plan,'free');await assert.rejects(()=>service.webhook({...event,livemode:false}),/live/);
 f.customer.metadata.cova_user_id='22222222-2222-4222-8222-222222222222';await assert.rejects(()=>service.status({id:OWNER}),/ownership/);
 f.account.charges_enabled=false;await assert.rejects(()=>service.status({id:OWNER}),/enabled/);
 for(const bad of [{id:LIVE_PRO.original},{product:'prod_wrong'},{unit_amount:2900},{unit_amount:3000},{currency:'eur'},{active:false},{recurring:{interval:'year',interval_count:1}},{recurring:{interval:'month',interval_count:2}},{recurring:{interval:'month',interval_count:1,usage_type:'metered'}},{livemode:false}]){const badFixture=fixture();Object.assign(badFixture.price,bad);await assert.rejects(()=>createBillingService({config:billingConfig(env),stripe:badFixture.stripe,store:badFixture.store}).checkout({id:OWNER}));}
});

test('both Cova catalog settings sell only the $10 price and keep the original ID for renewals',()=>{
 assert.notEqual(LIVE_PRO.monthly,LIVE_PRO.original);
 for(const price of [LIVE_PRO.original,LIVE_PRO.monthly]){
  const config=billingConfig({...env,STRIPE_PRO_PRICE_ID:price});
  assert.equal(config.priceId,LIVE_PRO.monthly);
  assert.equal(config.legacyPriceId,LIVE_PRO.original);
  assert.equal(config.amount,1000);
 }
 assert.throws(()=>billingConfig({...env,STRIPE_PRO_PRICE_ID:'price_unknown'}),/Unrecognized/);
});

test('original invoices keep access and cancellation at $29, then a new checkout uses $10',async()=>{
 const f=fixture(),user={id:OWNER,plan:'free'};
 const service=createBillingService({config:billingConfig(env),stripe:f.stripe,store:f.store});
 f.store.rows.set(OWNER,{ownerId:OWNER,customerId:f.customer.id});
 const line={quantity:1,price:LIVE_PRO.original,subscription:'sub_original',period:{end:Math.floor(Date.now()/1000)+86400}};
 const invoice={id:'in_original',livemode:true,customer:f.customer.id,status:'paid',lines:{has_more:false,data:[line]}};
 const sub={id:'sub_original',customer:f.customer.id,livemode:true,status:'active',
  items:{data:[{price:{id:LIVE_PRO.original},quantity:1}]},latest_invoice:invoice};
 f.setSub(sub);
 const current=await service.status(user);
 assert.equal(current.plan,'pro');assert.equal(current.amount,2900);assert.equal(current.canCheckout,false);
 await assert.rejects(()=>service.checkout(user),e=>e.statusCode===409);
 line.price=LIVE_PRO.monthly;
 assert.equal((await service.status(user)).plan,'free','different allowed prices cannot be mixed on one invoice');
 line.price=LIVE_PRO.original;
 await service.webhook({id:'evt_renewed',type:'invoice.paid',livemode:true,data:{object:{customer:f.customer.id}}});
 assert.equal(f.store.rows.get(OWNER).state.plan,'pro');
 f.stripe.subscriptions.update=async(id,body)=>{
  assert.equal(id,sub.id);assert.deepEqual(body,{cancel_at_period_end:true});return Object.assign(sub,body);
 };
 const ending=await service.cancel(user);
 assert.equal(ending.amount,2900);assert.equal(ending.plan,'pro');assert.equal(ending.canCancel,false);
 sub.status='canceled';
 const expired=await service.status(user);
 assert.equal(expired.plan,'free');assert.equal(expired.amount,1000);assert.equal(expired.canCheckout,true);
 await service.checkout(user);
 assert.deepEqual(f.calls.find(c=>c[0]==='checkout')[1].line_items,[{price:LIVE_PRO.monthly,quantity:1}]);
});

function openCheckout(){
 const f=fixture(),service=createBillingService({config:billingConfig(env),stripe:f.stripe,store:f.store});
 const previous={id:'cs_old',status:'open',livemode:true,mode:'subscription',customer:f.customer.id,client_reference_id:OWNER,
  amount_total:2900,currency:'usd',url:'https://checkout.stripe.com/c/pay/cs_old',
  line_items:{has_more:false,data:[{price:{id:LIVE_PRO.original},quantity:1}]}};
 f.store.rows.set(OWNER,{ownerId:OWNER,customerId:f.customer.id,checkoutAttempt:{sessionId:previous.id,id:'old',started:Date.now()}});
 const sessions=f.stripe.checkout.sessions,lookup=sessions.retrieve;
 sessions.retrieve=async(id,opts)=>{
  assert.deepEqual(opts.expand,['line_items']);return id===previous.id?previous:lookup(id);
 };
 sessions.expire=async id=>{
  assert.equal(id,previous.id);f.calls.push(['expire',id]);return {...previous,status:'expired'};
 };
 return {...f,previous,checkout:()=>service.checkout({id:OWNER})};
}

test('a verified $29 checkout expires before opening $10 and retry reuses only the new session',async()=>{
 const f=openCheckout(),first=await f.checkout();
 assert.notEqual(first.url,f.previous.url);
 assert.deepEqual(await f.checkout(),first);
 assert.deepEqual(f.calls.map(c=>c[0]),['expire','checkout']);
 assert.deepEqual(f.calls[1][1].line_items,[{price:LIVE_PRO.monthly,quantity:1}]);
});

test('a foreign, ambiguous or wrongly priced open session is never returned or replaced',async()=>{
 for(const change of [{customer:'cus_other'},{client_reference_id:'other'},{line_items:undefined},
  {line_items:{has_more:false,data:[{price:'price_unrelated',quantity:1}]}},
  {line_items:{has_more:false,data:[{price:LIVE_PRO.monthly,quantity:1}]}}]){
  const f=openCheckout();Object.assign(f.previous,change);
  await assert.rejects(f.checkout,e=>e.statusCode===409);assert.equal(f.calls.length,0);
 }
 const f=openCheckout();f.stripe.checkout.sessions.expire=async()=>f.previous;
 await assert.rejects(f.checkout,e=>e.statusCode===409);assert.equal(f.calls.length,0);
});

test('a new session with the wrong total cannot send a customer to Stripe',async()=>{
 const f=fixture(),service=createBillingService({config:billingConfig(env),stripe:f.stripe,store:f.store});
 const sessions=f.stripe.checkout.sessions,create=sessions.create;
 sessions.create=async p=>({...await create(p),amount_total:2900});
 await assert.rejects(()=>service.checkout({id:OWNER}),/total/);
 assert.equal(f.store.rows.get(OWNER).checkoutAttempt.sessionId,undefined);
});
