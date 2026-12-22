import {mock} from 'node:test';
import assert from 'node:assert/strict';
import {db,save,seedWriter,password} from './cohort-fixture.mjs';
import {JANUARY,NOVEMBER,FOUNDING,signupPath,paymentPath} from '../lib/cohorts.js';
import {issueSession} from '../lib/admin-auth.js';
import {digest} from '../lib/participant-auth.js';

mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-24T18:00:00Z')});
const {default:participant} = await import('../api/participant.js');
const {default:signup} = await import('../api/signup.js');
const {default:payment} = await import('../api/admin-payment.js');
const {default:enroll} = await import('../api/admin-enrollment.js');
const {default:roster} = await import('../api/admin-signups.js');
const {getStore} = await import('../lib/store.js');
const {makePasswordReset,activate} = await import('../lib/participant-store.js');
const {createWelcomeLinkPreparer} = await import('../lib/welcome-link.js');
const prepare = createWelcomeLinkPreparer({read:async path=>db.get(path),write:async()=>assert.fail('Unexpected login change')});
const admin = '__Host-wogb_admin='+issueSession();
const a = await seedWriter('April Comic',1,{founding:true,missed:[0]});
const b = await seedWriter('Ben Writer',2);
save('preferences/'+NOVEMBER+'/'+a.id+'.json',{email:false});
const host = 'preview.example.invalid';
async function call(cookie,body,cohort=JANUARY,handler=participant,action=''){
  const headers = {host,origin:'https://'+host,'content-type':'application/json',cookie};
  const result = {};
  const query = new URLSearchParams({cohort,...(typeof action==='string'?{action}:action)});
  await handler({headers,body,method:body?'POST':'GET',url:'/api/test?'+query},{
    setHeader(name,value){if(name==='Set-Cookie')result.cookie=value.split(';')[0];},
    status(status){result.status=status;return this;},
    json(data){result.data=data;}
  });
  return result;
}
const join = {action:'join-next'};
const community = (cookie,round)=>call(cookie,null,round,participant,'community');
const finances = async()=> (await call(admin,null,NOVEMBER,participant,'admin-finances')).data.records;
const requestsIndex = (cookie=admin)=>call(cookie,null,JANUARY,roster,{view:'renewals'});
const login = async identifier => {
  const response = await call('',{action:'login',identifier,password});
  assert.equal(response.status,200);
  return response.cookie;
};
const alice = await login(a.email);
const ben = await login(b.phone);
assert.equal((await call('',join)).status,401);
assert.equal((await call(alice,join,NOVEMBER)).status,409);
assert.equal((await call(alice,{...join,rollover:true})).status,400);
assert.equal((await call(alice,null)).data.next.canJoin,true);
assert.equal((await call(ben,null)).data.next.canJoin,true);
assert.equal((await call(alice,null,'other')).status,400);
assert.equal((await call(alice,null,JANUARY,roster)).status,401);
assert.equal((await requestsIndex(alice)).status,401);
assert.deepEqual((await requestsIndex()).data.renewals,[]);
assert.equal((await call(admin,null,JANUARY,roster)).data.signups.length,0);

const publicSignup = {name:'A Writer',phone:'2025550123',email:a.email,cohort:JANUARY,
  consent:true,sms:false,socialProfile:'instagram.com/fixture'};
for (const writer of [a,b]) {
  assert.equal((await call('',{...publicSignup,email:writer.email},JANUARY,signup)).status,200);
  assert.equal(db.has(signupPath(digest(JANUARY+':'+writer.email),JANUARY)),false);
}
const before = structuredClone([...db].filter(([key])=>key.startsWith('accounts/')||key.startsWith('checkins/')||key.startsWith('cohorts/'+NOVEMBER+'/')));
const requests = await Promise.all([call(alice,join),call(alice,join)]);
assert.ok(requests.every(r=>r.status===200&&r.data.requested&&!r.data.paid&&!r.data.enrolled));
assert.equal((await call(admin,null,JANUARY,roster)).data.signups.length,1);
const firstRequest={id:a.id,accountSignupCreatedAt:a.createdAt,requestedAt:new Date().toISOString(),paid:false,enrolled:false};
assert.deepEqual((await requestsIndex()).data.renewals,[firstRequest]);
mock.timers.tick(60000);
assert.equal((await call(alice,join)).status,200);
assert.deepEqual((await requestsIndex()).data.renewals,[firstRequest]);
assert.equal((await community(alice,JANUARY)).status,403);
const pay = (id,method='venmo')=>call(admin,{id,paid:true,method,expectedVersion:null},JANUARY,payment);
const enrollWriter = (id,expectedVersion)=>call(admin,{id,enrolled:true,expectedVersion},JANUARY,enroll);
assert.equal((await enrollWriter(a.id,null)).status,422);
assert.equal((await pay(a.id,'rollover')).status,400);
await assert.rejects(getStore().setPayment(a.id,true,null,JANUARY,'rollover',1000),/new \$150/);
const receipt = (await pay(a.id)).data.payment;
assert.equal(receipt.amountCents,15000);
assert.equal(receipt.rolloverCents,0);
assert.deepEqual((await requestsIndex()).data.renewals,[{...firstRequest,paid:true}]);
assert.equal((await community(alice,JANUARY)).status,403);
assert.equal((await enrollWriter(a.id,receipt.paymentVersion)).status,200);
assert.deepEqual((await requestsIndex()).data.renewals,[{...firstRequest,paid:true,enrolled:true}]);
const januaryBeforePayout = structuredClone(db.get(paymentPath(a.id,JANUARY)));
const amounts = await finances();
const payout = (person,extra={})=>({
  action:'admin-payout',id:person.id,sent:true,amountCents:person.projectedCents,
  expectedVersion:person.payoutVersion,paidOn:'2026-12-23',reference:'  private-reference  ',...extra
});
const ar = amounts.find(p=>p.id===a.id),br = amounts.find(p=>p.id===b.id);
assert.equal(ar.balanceCents,14500);
assert.equal(br.balanceCents,15500);
assert.equal((await call(alice,payout(ar),NOVEMBER)).status,401);
assert.equal((await call(admin,payout(ar,{amountCents:15000}),NOVEMBER)).status,400);
assert.equal((await call(admin,payout(ar,{paidOn:'2026-12-25'}),NOVEMBER)).status,400);
assert.equal((await call(admin,payout(ar,{paidOn:'2026-02-31'}),NOVEMBER)).status,400);
assert.equal((await call(admin,payout(ar),JANUARY)).status,422);
for(const r of [ar,br]){
  const saved = (await call(admin,payout(r),NOVEMBER)).data.payout;
  assert.equal(saved.paidOn,'2026-12-23');
  assert.equal(saved.recordedAt,'2026-12-24T18:01:00.000Z');
  assert.equal(saved.reference,'private-reference');
  assert.equal((await call(admin,payout(r),NOVEMBER)).status,409);
  if (r===ar) {
    // Even dropping an unpaid-out writer would recalculate an already paid share.
    for(const writer of [a,b]){
      const expectedVersion=db.get(paymentPath(writer.id,NOVEMBER)).etag;
      const update={id:writer.id,expectedVersion};
      assert.equal((await call(admin,{...update,enrolled:false},NOVEMBER,enroll)).status,409);
      assert.equal((await call(admin,{...update,paid:false},NOVEMBER,payment)).status,409);
    }
    assert.deepEqual((await finances()).map(p=>p.projectedCents),amounts.map(p=>p.projectedCents));
  }
}
assert.ok((await finances()).every(r=>r.balanceCents===0&&r.paidBack));
assert.deepEqual(db.get(paymentPath(a.id,JANUARY)),januaryBeforePayout);
const november = (await community(alice,NOVEMBER)).data;
assert.deepEqual(november.settlement,{paidBack:true,balanceCents:0,returnedCents:14500});
assert.equal(november.records.find(r=>r.id===november.me).projectedCents,14500);
assert.ok(!JSON.stringify(november).includes('private-reference'));
assert.equal((await call(ben,null)).data.next.novemberPaidBack,true);
assert.ok(!JSON.stringify(november).includes(a.email));
assert.ok(!JSON.stringify(november).includes(b.email));
assert.equal((await call(ben,join)).data.requested,true);
assert.equal((await call(ben,null)).data.next.paid,false);
const paidBen = (await finances()).find(r=>r.id===b.id);
const undo = await call(admin,payout(paidBen,{sent:false}),NOVEMBER);
assert.deepEqual(undo.data.payout.events.map(event=>event.sent),[true,false]);
assert.equal((await community(ben,NOVEMBER)).data.settlement.balanceCents,15500);
assert.equal((await call(ben,null)).data.next.requested,true);
assert.deepEqual([...db].filter(([key])=>key.startsWith('accounts/')||key.startsWith('checkins/')||key.startsWith('cohorts/'+NOVEMBER+'/')),before);
for(const writer of [a,b]){
  const record=db.get(signupPath(writer.id,JANUARY)).data;
  assert.equal(record.accountCohort,writer.accountCohort);
  assert.equal(record.accountSignupCreatedAt,writer.createdAt);
  assert.equal(record.source,'returning');
  assert.deepEqual(await prepare({id:writer.id,cohort:JANUARY,signup:record,origin:'https://'+host}),
    {url:'https://'+host+'/challenge?cohort=january-2027',setup:false});
  await login(writer.email);
  await login(writer.phone);
}
const jan = (await community(alice,JANUARY)).data;
assert.equal(jan.phase,'upcoming');
assert.equal(jan.preferences.email,false);
assert.equal(jan.settlement.balanceCents,15000);
assert.equal(jan.records[0].written,0);
const checkin = {action:'checkin',wrote:true};
assert.equal((await call(alice,checkin)).status,403);
const newcomer = {...publicSignup,email:'new@example.invalid'};
assert.equal((await call('',newcomer,JANUARY,signup)).status,200);
const newId=digest(JANUARY+':'+newcomer.email);
assert.equal(db.get(signupPath(newId,JANUARY)).data.source,'new');
assert.equal((await call(admin,null,JANUARY,roster)).data.signups.length,3);
const tracked=(await requestsIndex()).data.renewals;
assert.equal(tracked.length,2);
assert.ok(tracked.some(r=>r.id===b.id&&!r.paid&&!r.enrolled));
assert.ok(tracked.some(r=>r.id===a.id&&r.paid&&r.enrolled));
const reset=await makePasswordReset(b.email,JANUARY);
assert.equal(reset.id,b.id);
await activate(reset.id,reset.token,'replacement password',true);
assert.equal((await call(ben,null)).status,401);

mock.timers.setTime(Date.parse('2027-01-01T08:00:00Z'));
assert.equal((await call('',{...newcomer,email:'late@example.invalid'},JANUARY,signup)).status,409);
assert.equal((await call(alice,null)).data.next.open,false);
assert.equal((await call(alice,checkin)).data.checkin.date,'2027-01-01');
assert.equal((await community(alice,JANUARY)).data.records[0].written,1);
assert.equal((await community(alice,NOVEMBER)).data.settlement.balanceCents,0);
assert.equal((await community(alice,FOUNDING)).status,200);
mock.timers.reset();
