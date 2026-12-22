import {handle} from '../lib/handler.js';
import {JANUARY,NOVEMBER} from '../lib/cohorts.js';
import {nextRegistrationOpen} from '../lib/next-cohort.js';

export default async function handler(req,res){
  if(req.method==='GET'){
    const cohort=new URL(req.url||'/api/signup','https://'+req.headers.host).searchParams.get('cohort');
    res.setHeader('Cache-Control','no-store');
    if(cohort===NOVEMBER)return res.status(200).json({open:false});
    if(cohort!==JANUARY)return res.status(400).json({error:'Invalid cohort.'});
    return res.status(200).json({open:nextRegistrationOpen()});
  }
  return handle(req,res,'signup');
}
