import {reminderEmail} from './reminder-email.js';
import {cohortEmail, cohortPayload, currentLeaders} from './cohort-emails.js';
import {put,BlobPreconditionFailedError} from '@vercel/blob';
import {read,documents,getStore} from './store.js';
import {readPreferences} from './preferences.js';
import {settings} from './participant-store.js';
import {challengeState} from './challenge.js';
import {checkinPath,checkinPrefix,isFreeDay} from './free-extension.js';
import {FOUNDING,COHORTS,signupPath,paymentPath} from './cohorts.js';
export function reminderWindow(schedule,now=new Date(),cohort=FOUNDING){
 const state=challengeState(schedule,now);
 const hour=schedule.timezone?Number(new Intl.DateTimeFormat('en-US',{timeZone:schedule.timezone,hour:'2-digit',hourCycle:'h23'}).format(now)):null;
 const slot=hour===9?'morning':hour===19?'evening':null;
 const free=isFreeDay(cohort,state.today);
 const enabled=state.phase==='active'||free;
 return {...state,free,enabled,slot,due:enabled&&slot!==null};
}
function acceptsMail(person, preferences, slot) {
 return person.paid && person.enrolled && preferences?.email !== false &&
   !(slot === 'morning' && preferences?.emailTiming === 'evening');
}
export function needsReminder(person,checks,preferences,date,slot='evening'){
 return acceptsMail(person,preferences,slot) && !checks.some(c=>c.signupId===person.id&&c.signupCreatedAt===person.createdAt&&c.date===date&&c.completed!==false);
}
const options={access:'private',addRandomSuffix:false,contentType:'application/json',cacheControlMaxAge:60};
export async function deliverEmail(payload,key){
 const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
 const data=await response.json();if(!response.ok){const error=new Error(data.message||'Resend rejected email');error.providerStatus=response.status;throw error;}return data.id;
}
export async function runReminders({now=new Date(),...options}={}){
 const cohorts=[];
 for(const cohort of COHORTS){
  try{cohorts.push(await runCohortReminders({...options,now,cohort}));}
  catch(error){console.error('Reminder cohort failed:',cohort,error.name);cohorts.push({cohort,ok:false,error:'Reminder job failed.'});}
 }
 return {ok:cohorts.every(result=>result.ok),cohorts};
}
export async function runCohortReminders({now=new Date(),dryRun=false,previewSlot,cohort=FOUNDING}={}){
 const schedule=await settings(cohort),window=reminderWindow(schedule,now,cohort);
 const slot=dryRun&&['morning','evening'].includes(previewSlot)?previewSlot:(window.slot||'evening');
 if(!window.due&&!(dryRun&&window.enabled))return {ok:true,cohort,phase:window.phase,skipped:'Outside the active morning/evening reminder windows.',date:window.today};
 if (!dryRun && process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') {
  return {ok:true, cohort, skipped:'Scheduled email is disabled outside production.'};
 }
 if(!process.env.RESEND_API_KEY)return {ok:false,cohort,error:'Email provider is not configured.'};
 const [people,rawChecks,scheduled]=await Promise.all([
  getStore().adminList(cohort,{includeCheckins:false}),
  documents(checkinPrefix(cohort,window.today),{dataOnly:true}),
  cohortEmail(cohort, window.day)
 ]);
 const checks=rawChecks.map(c=>c.data);
 const milestone = scheduled?.enabled && !(window.day === 30 && slot === 'morning') ? scheduled : null;
 if (!milestone && !process.env.REMINDER_FROM) return {ok:false,cohort,error:'Reminder sender is not configured.'};
 const leaders = milestone?.includeLeaders ? currentLeaders(people, checks, schedule, window) : [];
 const summary={ok:true,cohort,date:window.today,slot,free:window.free,dryRun,eligible:0,sent:0,alreadySent:0,failed:0};
 if (milestone) summary.cohortEmails = 0;
 for (const person of people) {
  if (!person.paid || !person.enrolled) continue;
  try {
   const prefs = await readPreferences(cohort, person.id);
   if (!acceptsMail(person, prefs?.data, slot)) continue;

   // The first eligible slot replaces a reminder, even for writers who already checked in.
   // An evening-only writer or a late enrollment can still get the update at 7 pm.
   let email = milestone;
   if (email && slot === 'evening' && email.day !== 30) {
    const morning = await read(reminderIdentity(window.today, person, 'morning', cohort).path, {dataOnly:true});
    if (morning?.data.signupCreatedAt === person.createdAt && morning.data.cohortDay &&
        morning.data.status !== 'skipped') email = null;
   }
   if (!email && !needsReminder(person, checks, prefs?.data, window.today, slot)) continue;
   const {path, idempotencyKey} = reminderIdentity(window.today, person, slot, cohort);
   const previous = await read(path);
   const prior = previous?.data.signupCreatedAt === person.createdAt ? previous.data : null;
   summary.eligible++;
   if (prior?.status === 'sent') { summary.alreadySent++; continue; }
   // One provider key per writer and slot. Don't repurpose an attempted send
   // after the owner changes the schedule or the writer changes preferences.
   if (prior?.payload && prior.cohortDay !== email?.day) continue;
   if (email) summary.cohortEmails++;
   if (dryRun) continue;
   if (!email && !process.env.REMINDER_FROM) throw Error('Missing reminder sender');

   const record = {slot, signupCreatedAt:person.createdAt, date:window.today, status:'pending',
    ...(email ? {cohortDay:email.day} : {}), payload:prior?.payload};
   if (!record.payload && email?.day !== 30) {
    record.payload = email ? cohortPayload(email, cohort, person.email, {leaders}) :
     {from:process.env.REMINDER_FROM, to:[person.email], reply_to:process.env.REMINDER_REPLY_TO || undefined,
      ...reminderEmail({slot,cohort,free:window.free})};
   }
   let version = previous?.etag;
   async function persist(data) {
    const saved = await put(path, JSON.stringify(data), {...options, ...(version ? {ifMatch:version} : {allowOverwrite:false})});
    version = saved.etag;
   }
   await persist(record);
   // Recheck after claiming the slot. In particular, a fresh check-in removes
   // just the final nudge from Day 30, not the rest of the closing message.
   const [check, currentPrefs, payment, signup, current] = await Promise.all([
    read(checkinPath(cohort,person.id,window.today)), readPreferences(cohort,person.id),
    read(paymentPath(person.id,cohort)), read(signupPath(person.id,cohort)),
    email && cohortEmail(cohort, email.day)
   ]);
   const checkedIn = check?.data.signupCreatedAt === person.createdAt && check.data.completed !== false;
   if (signup?.data.createdAt !== person.createdAt || signup.data.email !== person.email ||
       !payment?.data.paid || !payment.data.enrolled ||
       (cohort !== FOUNDING && payment.data.signupCreatedAt !== person.createdAt) ||
       !acceptsMail(person, currentPrefs?.data, slot) || (!email && checkedIn) ||
       (email && (!current.enabled || current.version !== email.version))) {
    await persist({...record, payload:prior?.payload, status:'skipped'});
    continue;
   }
   if (!record.payload) {
    record.payload = cohortPayload(email, cohort, person.email, {checkedIn, leaders});
    await persist(record);
   }
   let emailId;
   try {
    emailId = await deliverEmail(record.payload, idempotencyKey);
   } catch (error) {
    await persist({...record, status:'failed'});
    throw error;
   }
   delete record.payload;
   await persist({...record, status:'sent', emailId, sentAt:new Date().toISOString()});
   summary.sent++;
  } catch (error) {
   if (error instanceof BlobPreconditionFailedError) { summary.alreadySent++; continue; }
   console.error('Reminder failed:',error.name,error.providerStatus||'');
   summary.failed++;
   summary.ok = false;
  }
 }
 return summary;
}

export function reminderIdentity(date,person,slot,cohort=FOUNDING){return {path:'mail/'+cohort+'/'+date+'/'+(slot==='morning'?'morning/':'')+person.id+'.json',idempotencyKey:'wogb-reminder-'+(cohort===FOUNDING?'':cohort+'-')+date+'-'+(slot==='morning'?'morning-':'')+person.id+'-'+person.createdAt.replace(/[^0-9]/g,'')};}
