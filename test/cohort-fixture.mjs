import {mock} from 'node:test';
import {randomBytes} from 'node:crypto';
import {FOUNDING, NOVEMBER, NOVEMBER_SCHEDULE, signupPath, paymentPath} from '../lib/cohorts.js';
import {addDays} from '../lib/challenge.js';
import {digest, passwordRecord} from '../lib/participant-auth.js';

// Load this fixture before importing handlers. No network, real credentials or real records.
export const db = new Map();
let version = 0;
class BlobPreconditionFailedError extends Error {}
class BlobNotFoundError extends Error {}
export function save(path, data) {
  const record = {data, etag:'v' + ++version};
  db.set(path, record);
  return record;
}
mock.module('@vercel/blob', {namedExports:{
  BlobPreconditionFailedError, BlobNotFoundError,
  get:async path => {
    const record = db.get(path);
    if(!record)return null;
    const bytes=Buffer.isBuffer(record.data)?record.data:JSON.stringify(record.data);
    return {statusCode:200,blob:{etag:record.etag},stream:new Blob([bytes]).stream()};
  },
  head:async path => db.get(path),
  put:async (path, raw, opts) => {
    const record = db.get(path);
    if ((opts.ifMatch && record?.etag !== opts.ifMatch) || (opts.allowOverwrite === false && record)) {
      throw new BlobPreconditionFailedError();
    }
    if(Buffer.isBuffer(raw))return {...save(path,raw),url:path};
    return save(path, JSON.parse(raw));
  },
  del:async () => { throw Error('No deletion expected'); },
  list:async ({prefix}) => ({
    blobs:[...db.keys()].filter(path => path.startsWith(prefix)).map(path => ({url:path, pathname:path})),
    hasMore:false
  })
}});
process.env.PARTICIPANT_SESSION_SECRET = randomBytes(32).toString('hex');
process.env.ADMIN_ACCESS_KEY = randomBytes(32).toString('hex');
delete process.env.RESEND_API_KEY;
globalThis.fetch = async () => { throw Error('External requests disabled in fixture'); };

export const password = 'local demo writer';
export async function seedWriter(name, index, {founding = false, november = 'enrolled', missed = []} = {}) {
  const email = name.split(' ')[0].toLowerCase() + '@example.invalid';
  const phone = '+1202555010' + index;
  const id = digest(founding ? email : NOVEMBER + ':' + email);
  const accountCohort = founding ? FOUNDING : NOVEMBER;
  const createdAt = '2026-11-18T16:00:00Z';
  const accountDate = founding ? '2026-10-18T16:00:00Z' : createdAt;
  const contact = {name,email,phone,sms:false};
  if (founding) {
    save('challenge/' + FOUNDING + '.json', {startDate:'2026-10-19', timezone:'America/Los_Angeles'});
    save(signupPath(id), {...contact,createdAt:accountDate});
    save(paymentPath(id), {paid:true,enrolled:true,enrolledAt:accountDate});
    for (let i=0; i<30; i++) {
      const date = addDays('2026-10-19',i);
      save('checkins/'+FOUNDING+'/'+id+'/'+date+'.json',{signupId:id,signupCreatedAt:accountDate,date,completed:true});
    }
  }
  // Accounts created on the original release didn't store accountCohort.
  save('accounts/'+id+'.json', {
    ...await passwordRecord(password), authVersion:'demo', signupCreatedAt:accountDate, ...(!founding ? {accountCohort} : {})
  });
  const writer = {id,...contact,accountCohort,createdAt:accountDate};
  if (founding && november === 'skipped') return writer;
  save(signupPath(id,NOVEMBER), {
    ...contact, createdAt,
    ...(founding ? {source:'returning', foundingSignupCreatedAt:accountDate} : {source:'new'})
  });
  if (founding && november === 'requested') return writer;
  save(paymentPath(id,NOVEMBER), {signupCreatedAt:createdAt, paid:true, enrolled:true, enrolledAt:createdAt, method:'venmo'});
  for (let i=0; i<30; i++) {
    if (missed.includes(i)) continue;
    const date = addDays(NOVEMBER_SCHEDULE.startDate,i);
    save('checkins/'+NOVEMBER+'/'+id+'/'+date+'.json',{signupId:id,signupCreatedAt:createdAt,date,completed:true});
  }
  return writer;
}
