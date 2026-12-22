import {FOUNDING, JANUARY, COHORTS} from '../lib/cohorts.js';
import {authenticated,json} from '../lib/admin-auth.js';
import {getStore} from '../lib/store.js';
export default async function handler(req,res){
  if(!authenticated(req))return json(res,401,{error:'Admin sign-in required.'});
  if(req.method!=='GET')return json(res,405,{error:'GET required.'});
  const query=new URL(req.url||'/api/admin-signups','https://'+req.headers.host).searchParams;
  const cohort=query.get('cohort')??FOUNDING;
  if(!COHORTS.includes(cohort))return json(res,400,{error:'Invalid cohort.'});
  try{
    if(cohort===JANUARY && query.get('view')==='renewals'){
      // The older rosters only need request status, never January writing or contacts.
      const people=await getStore().adminList(cohort,{includeCheckins:false});
      const renewals=people.filter(p=>p.requestedAt).map(({id,accountSignupCreatedAt,requestedAt,paid,enrolled})=>
        ({id,accountSignupCreatedAt,requestedAt,paid,enrolled}));
      return json(res,200,{renewals});
    }
    return json(res,200,{signups:await getStore().adminList(cohort),stakeCents:15000});
  }
  catch(error){console.error('Admin list failed:',error.name);return json(res,503,{error:'Could not load signups. Please refresh.'});}
}
