import {createFundingLock, FundingConflict, assertRolloverAvailable} from './funding.js';
import {normalizeSocialProfile} from '../public/social-profile.js';
import {FOUNDING, NOVEMBER, JANUARY, accountLink, paymentMatches, signupPath, paymentPath, signupPrefix, paymentPrefix} from './cohorts.js';
import {createHash} from 'node:crypto';
import {get,head,put,del,list,BlobPreconditionFailedError,BlobNotFoundError} from '@vercel/blob';

const digest=value=>createHash('sha256').update(value).digest('hex');
const options={access:'private',addRandomSuffix:false,contentType:'application/json',cacheControlMaxAge:60};
export function sameBlobVersion(downloadEtag,currentEtag){return typeof downloadEtag==='string'&&typeof currentEtag==='string'&&downloadEtag.replace(/^W\//,'')===currentEtag;}
export async function read(path,{attempt=0,dataOnly=false}={}){
  const result=await get(path,{access:'private',useCache:false});
  if(!result || result.statusCode!==200)return null;
  const data=await new Response(result.stream).json();let etag=result.blob.etag;
  // Compressed downloads carry weak ETags, which cannot be used for If-Match.
  // Compare against the storage metadata before pairing a strong ETag with data.
  if(!dataOnly && etag.startsWith('W/')){
    let metadata;try{metadata=await head(path);}catch(error){if(error instanceof BlobNotFoundError&&attempt<2)return read(path,{attempt:attempt+1,dataOnly});throw error;}
    if(!sameBlobVersion(etag,metadata.etag)){if(attempt<2)return read(path,{attempt:attempt+1,dataOnly});throw new BlobPreconditionFailedError('Record changed while reading. Retry the request.');}
    etag=metadata.etag;
  }
  return {data,etag:dataOnly?null:etag};
}
export async function documents(prefix,{dataOnly=false}={}){
  const records=[];let cursor;
  do{
    const page=await list({prefix,cursor,limit:1000});
    for(let offset=0;offset<page.blobs.length;offset+=20){
      const batch=await Promise.all(page.blobs.slice(offset,offset+20).map(async blob=>{
        const saved=await read(blob.url,{dataOnly});
        return saved?{...saved,id:blob.pathname.slice(prefix.length).replace(/\.json$/,'')}:null;
      }));
      records.push(...batch.filter(Boolean));
    }
    cursor=page.hasMore?page.cursor:undefined;
  }while(cursor);
  return records;
}
export class PaymentConflict extends Error {}
export class SignupNotFound extends Error {}
export class PaymentRequired extends Error {}
export function commitment(previous,change,now=new Date().toISOString()){
  const paid=change.paid ?? (previous?.paid===true);
  const enrolled=paid && (change.enrolled ?? (previous?.enrolled===true));
  if(change.enrolled===true && !paid)throw new PaymentRequired();
  return {paid,method:'venmo',amountCents:paid?15000:0,paidAt:paid?(previous?.paidAt||now):null,
    enrolled,enrolledAt:enrolled?(previous?.enrolledAt||now):null,cohortId:enrolled?(change.cohort ?? FOUNDING):null,updatedAt:now};
}
export const withFundingLock=createFundingLock({read,write:async(path,data,etag)=>put(path,JSON.stringify(data),{...options,...(etag?{ifMatch:etag}:{allowOverwrite:false})})});
async function saveCommitment(id,expectedVersion,change,cohort){
  return withFundingLock(id,()=>saveCommitmentLocked(id,expectedVersion,change,cohort));
}
async function saveCommitmentLocked(id,expectedVersion,change,cohort){
  const signup=await read(signupPath(id,cohort));
  if(!signup)throw new SignupNotFound();
  const path=paymentPath(id,cohort);
  const previous=await read(path);
  if((previous?.etag||null)!==expectedVersion)throw new PaymentConflict();
  const payment={signupId:id,...commitment(previous?.data,{...change,cohort})};
  // Changing who participated recalculates every closed day's pool. As with
  // check-in edits, preserve the ledger once any payout has been recorded.
  const wasEnrolled=previous?.data.paid===true && previous.data.enrolled===true;
  if(payment.enrolled!==wasEnrolled){
    const payouts=await documents('payouts/'+cohort+'/',{dataOnly:true});
    if(payouts.some(p=>p.data.sent)){
      throw new FundingConflict('This would change the payout totals. Undo recorded payouts for this cohort before changing its enrollment.');
    }
  }
  if(cohort!==FOUNDING){
    if(cohort===JANUARY && (change.method==='rollover'||change.rolloverCents||(change.paid===true&&change.method!=='venmo'))){
      throw new FundingConflict('January requires a new $150 Venmo payment.');
    }
    if(previous && previous.data.signupCreatedAt!==signup.data.createdAt)throw new PaymentConflict();
    payment.method=payment.paid?(change.method ?? previous?.data.method):null;
    payment.signupCreatedAt=signup.data.createdAt;
    if(payment.method==='rollover' && (cohort!==NOVEMBER || signup.data.source!=='returning'))throw new PaymentRequired();
    payment.rolloverCents=payment.method==='rollover'?(change.rolloverCents ?? previous?.data.rolloverCents ?? 15000):0;
    if(cohort===NOVEMBER && (payment.method==='rollover'||previous?.data.method==='rollover')){
      const payout=await read('payouts/'+FOUNDING+'/'+id+'.json');
      if(payout?.data.sent && payout.data.appliedToNovemberCents && payout.data.signupCreatedAt===signup.data.foundingSignupCreatedAt &&
        (payment.method!=='rollover'||payment.rolloverCents!==payout.data.appliedToNovemberCents)){
        throw new FundingConflict('Undo the founding remainder payout before changing this rollover.');
      }
      if(payment.method==='rollover'&&change.paid===true){
        assertRolloverAvailable(payout?.data,signup.data.foundingSignupCreatedAt);
        const {adminFinances}=await import('./community-store.js');
        const finance=await adminFinances(FOUNDING);
        const balance=finance.records.find(p=>p.id===id&&p.createdAt===signup.data.foundingSignupCreatedAt);
        if(finance.phase!=='ended'||finance.unallocatedCents||!balance)throw new FundingConflict('The founding balance must be settled before rollover.');
        if(!Number.isInteger(payment.rolloverCents)||payment.rolloverCents<1||payment.rolloverCents>Math.min(15000,balance.projectedCents))throw new FundingConflict('Rollover cannot exceed this writer’s available founding balance.');
      }
    }
  }
  try{
    const result=await put(path,JSON.stringify(payment),{...options,...(previous?{ifMatch:previous.etag}:{allowOverwrite:false})});
    return {...payment,paymentVersion:result.etag};
  }catch(error){
    if(error instanceof BlobPreconditionFailedError)throw new PaymentConflict();
    const current=await read(path);
    if((current?.etag||null)!==expectedVersion)throw new PaymentConflict();
    throw error;
  }
}
export function getStore(){
  return {
    async adminList(cohort=FOUNDING,{includeCheckins=true}={}){
      const [signups,payments,checks]=await Promise.all([
        documents(signupPrefix(cohort),{dataOnly:true}),
        documents(paymentPrefix(cohort)),
        includeCheckins ? documents('checkins/'+cohort+'/',{dataOnly:true}) : []
      ]);
      const byId=new Map(payments.map(p=>[p.id,p]));
      return signups.map(s=>{
        const saved=byId.get(s.id);
        const payment=paymentMatches(s.data,saved?.data,cohort)?saved:null;
        const completed=checks.filter(c=>c.data.signupId===s.id&&c.data.signupCreatedAt===s.data.createdAt&&c.data.completed!==false).map(c=>c.data.date).sort();
        return {completedDays:completed.length,lastCheckin:completed.at(-1)||null,id:s.id,name:s.data.name,email:s.data.email,phone:s.data.phone,socialProfile:normalizeSocialProfile(s.data.socialProfile),sms:!!s.data.sms,createdAt:s.data.createdAt,
          source:s.data.source,accountSignupCreatedAt:accountLink(s.data,cohort).createdAt,
          ...(cohort===JANUARY&&s.data.source==='returning'?{
            requestedAt:s.data.createdAt, accountCohort:s.data.accountCohort, renewedFrom:s.data.renewedFrom??NOVEMBER
          }:{}),
          rollover:s.data.rollover,rolloverCents:payment?.data.rolloverCents,method:payment?.data.method||null,paid:payment?.data.paid===true,paidAt:payment?.data.paidAt||null,
          enrolled:payment?.data.paid===true && payment?.data.enrolled===true,enrolledAt:payment?.data.enrolledAt||null,cohortId:payment?.data.cohortId||null,
          updatedAt:payment?.data.updatedAt||null,paymentVersion:payment?.etag||null};
      }).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
    },
    async setPayment(id,paid,expectedVersion,cohort=FOUNDING,method,rolloverCents){return saveCommitment(id,expectedVersion,{paid,method,rolloverCents},cohort);},
    async setEnrollment(id,enrolled,expectedVersion,cohort=FOUNDING){return saveCommitment(id,expectedVersion,{enrolled},cohort);},
    async allowRequest(ip){
      const path='limits/'+digest(ip)+'.json';
      const window=Math.floor(Date.now()/600000);
      for(let attempt=0;attempt<4;attempt++){
        const previous=await read(path);
        const requests=previous?.data.window===window?previous.data.requests+1:1;
        if(requests>20)return false;
        try{
          await put(path,JSON.stringify({window,requests}),{...options,...(previous?{ifMatch:previous.etag}:{allowOverwrite:false})});
          return true;
        }catch(error){
          // Retry concurrent writes, but never turn a storage failure into a pass.
          if(attempt===3)throw error;
        }
      }
      return false;
    },
    async add(person,cohort=FOUNDING,returningId){
      // Keep an existing writer on one login. Public submissions must never
      // become renewal requests or duplicate an existing member's January spot.
      if(cohort===JANUARY && person.source==='new'){
        const foundingId=digest(person.email);
        const novemberId=digest(NOVEMBER+':'+person.email);
        const previous=[[FOUNDING,foundingId],[NOVEMBER,foundingId],[NOVEMBER,novemberId]];
        const members=await Promise.all(previous.map(async ([round,id])=>{
          const [signup,payment]=await Promise.all([read(signupPath(id,round)),read(paymentPath(id,round))]);
          return paymentMatches(signup?.data,payment?.data,round) && payment.data.paid && payment.data.enrolled;
        }));
        if(members.some(Boolean))return;
      }
      const id=person.source==='returning'?returningId:digest(cohort===FOUNDING?person.email:cohort+':'+person.email);
      if(!/^[a-f0-9]{64}$/.test(id))throw new SignupNotFound();
      const path=signupPath(id,cohort);
      if(await read(path))return;
      try{
        await put(path,JSON.stringify({...person,consentVersion:'2026-10-19',createdAt:new Date().toISOString()}),{...options,allowOverwrite:false});
      }catch(error){
        // Concurrent duplicates never overwrite contact details or consent.
        if(!await read(path))throw error;
      }
    },
    async remove(email,phone){
      const id=digest(email);
      const path=signupPath(id);
      const saved=await read(path);
      if(!saved || saved.data.phone!==phone)return;
      // The founding signup is also the root login for later renewals.
      // Removing it through the public list form would orphan those accounts.
      const [payment,account,november,january]=await Promise.all([
        read(paymentPath(id)),read('accounts/'+id+'.json'),
        read(signupPath(id,NOVEMBER)),read(signupPath(id,JANUARY))
      ]);
      if(payment?.data.paid || account?.data.signupCreatedAt===saved.data.createdAt ||
        november?.data.foundingSignupCreatedAt===saved.data.createdAt ||
        january?.data.accountSignupCreatedAt===saved.data.createdAt)return;
      try{await del(path,{ifMatch:saved.etag});}
      catch(error){if(!(error instanceof BlobPreconditionFailedError))throw error;}
    }
  };
}
