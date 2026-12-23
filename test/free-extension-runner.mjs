import {mock} from 'node:test';
import assert from 'node:assert/strict';
import {db, save, seedWriter} from './cohort-fixture.mjs';
import {issueParticipant} from '../lib/participant-auth.js';
import {FOUNDING, NOVEMBER, JANUARY} from '../lib/cohorts.js';

mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-22T07:59:59Z')});
const {default:participant} = await import('../api/participant.js');
const {default:photo} = await import('../api/photo.js');
const {adminFinances, recordPayout} = await import('../lib/community-store.js');
const {getStore} = await import('../lib/store.js');
const store=getStore();
const founder=await seedWriter('Original Writer',1,{founding:true,missed:[0,2]});
const writer=await seedWriter('November Writer',2);
const skipped=await seedWriter('Skipped November',3,{founding:true,november:'skipped'});
const pending=await seedWriter('Pending Writer',4,{founding:true,november:'requested'});
const first='2026-12-22', last='2026-12-31';
const free={action:'free-checkin',date:first,wrote:true};
const paid={action:'checkin',wrote:true};
const host='preview.example.invalid';
async function call(person,body,cohort=NOVEMBER,handler=participant,id=''){
  const cookie=person?'__Host-wogb_participant='+issueParticipant(person.id,'demo'):'';
  const headers={host,origin:'https://'+host,cookie,'content-type':'application/json'};
  const result={};
  const url=handler===photo?'/api/photo?cohort='+cohort+'&id='+id:'/api/participant?cohort='+cohort+'&action=community';
  await handler({url,headers,body,method:body?'POST':'GET'},{
    setHeader(){},
    status(code){result.status=code;return this;},
    json(data){result.data=data;},
    send(bytes){result.bytes=bytes;}
  });
  return result;
}
async function board(person=founder,cohort=NOVEMBER){
  const r=await call(person,null,cohort);
  assert.equal(r.status,200);
  return r.data;
}
const mine=b=>b.extension.records.find(r=>r.id===b.me);
const novemberData=()=>structuredClone([...db].filter(([key])=>
  ['ledger/','payouts/','checkins/','cohorts/'].some(prefix=>key.startsWith(prefix+NOVEMBER+'/'))));

assert.equal((await board()).extension,null);
assert.equal((await call(founder,free)).status,403);
mock.timers.tick(1000);
assert.equal((await call(null,free)).status,401);
for(const person of [skipped,pending]){
  assert.equal((await call(person,free)).status,403);
  assert.equal((await call(person)).status,403);
}
assert.equal((await call(founder,free,FOUNDING)).status,403);
assert.equal((await call(founder,paid)).status,403);
assert.equal((await call(founder,{...free,wrote:false})).status,400);
for(const date of [undefined,'2026-12-21','2026-12-23',last]){
  assert.equal((await call(writer,{...free,date})).status,409);
}
const original=(await adminFinances(NOVEMBER)).records.find(p=>p.id===founder.id);
await recordPayout(founder.id,{sent:true,amountCents:original.balanceCents,expectedVersion:null},NOVEMBER);
const before=await adminFinances(NOVEMBER);
assert.equal(before.records.find(p=>p.id===founder.id).balanceCents,0);
assert.ok(before.records.find(p=>p.id===writer.id).balanceCents>0);
const locked=novemberData();
const roster=await store.adminList(NOVEMBER);
const initial=await board();
assert.equal(initial.phase,'ended');
assert.equal(initial.extension.day,1);
assert.equal(initial.extension.dates.length,10);
assert.equal(initial.extension.dates.at(-1),last);
assert.equal(initial.extension.records.length,2);
assert.equal(mine(initial).total,28);
assert.equal(mine(initial).todayCompleted,false);
const privateNote={text:'Only I can see this draft',shared:false};
const edit={action:'edit-writing',date:first,content:{text:'Revised',shared:true}};
assert.equal((await call(founder,edit)).status,403);
const saved=await call(founder,{...free,content:privateNote});
assert.equal(saved.status,200);
assert.equal(saved.data.checkin.alreadyCompleted,false);
assert.equal((await call(founder,{...free,content:edit.content})).data.checkin.alreadyCompleted,true);
const after=await board();
assert.equal(mine(after).total,29);
assert.equal(mine(after).written,1);
assert.equal(mine(after).todayCompleted,true);
assert.equal(after.posts[0].text,privateNote.text);
assert.deepEqual(after.records,initial.records);
assert.deepEqual(after.settlement,initial.settlement);
assert.equal((await board(writer)).posts.length,0);
assert.equal((await call(founder,edit)).status,200);
assert.equal((await board(writer)).posts[0].text,edit.content.text);
const race=await Promise.all([call(writer,free),call(writer,free)]);
assert.deepEqual(race.map(r=>r.data.checkin.alreadyCompleted).sort(),[false,true]);
assert.equal((await board(writer)).extension.records[0].total,31);
// A saved free-day photo is private until its owner shares the post.
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const upload={image:'data:image/png;base64,'+png};
assert.equal((await call(writer,{...upload,date:last},NOVEMBER,photo)).status,403);
const photoId=(await call(writer,{...upload,date:first},NOVEMBER,photo)).data.id;
const viewPhoto=person=>call(person,null,NOVEMBER,photo,photoId);
assert.deepEqual((await viewPhoto(writer)).bytes,Buffer.from(png,'base64'));
assert.equal((await call(founder,{...edit,content:{photoId,shared:true}})).status,400);
for(const shared of [false,true,false]){
  assert.equal((await call(writer,{...edit,content:{photoId,shared}})).status,200);
  assert.equal((await viewPhoto(founder)).status,shared?200:404);
}
assert.deepEqual(await store.adminList(JANUARY),[]);
assert.deepEqual(await adminFinances(NOVEMBER),before);

// A separate, explicit renewal still permits free days up to midnight Pacific.
assert.equal((await call(founder,{action:'join-next'},JANUARY)).status,200);
const payment=await store.setPayment(founder.id,true,null,JANUARY,'venmo',0);
await store.setEnrollment(founder.id,true,payment.paymentVersion,JANUARY);
assert.equal((await call(founder,free,JANUARY)).status,403);
assert.equal((await call(founder,paid,JANUARY)).status,403);
const january=await store.adminList(JANUARY);
mock.timers.setTime(Date.parse('2027-01-01T07:59:59Z'));
assert.equal((await call(founder,free)).status,409);
save('free-checkins/'+NOVEMBER+'/'+founder.id+'/2026-12-25.json',{
  signupId:founder.id,signupCreatedAt:'older-signup',date:'2026-12-25'
});
assert.equal((await call(founder,{...free,date:last})).data.checkin.day,10);
assert.equal(mine(await board()).total,30);
assert.deepEqual(await store.adminList(JANUARY),january);
mock.timers.tick(1000);
assert.equal((await call(writer,{...free,date:last})).status,403);
assert.equal((await call(writer,{...free,date:'2027-01-01'})).status,403);
assert.equal((await call(writer,upload,NOVEMBER,photo)).status,403);
const archive=await board();
assert.equal(archive.extension.active,false);
assert.equal(mine(archive).written,2);
assert.equal(mine(archive).todayCompleted,false);
assert.deepEqual(archive.records,initial.records);
assert.deepEqual(await store.adminList(NOVEMBER),roster);
assert.deepEqual((await adminFinances(NOVEMBER)).records,before.records);
assert.deepEqual(novemberData(),locked);
assert.equal((await call(founder,paid,JANUARY)).data.checkin.day,1);
const januaryBoard=await board(founder,JANUARY);
assert.equal(januaryBoard.extension,null);
assert.equal(januaryBoard.records[0].written,1);
