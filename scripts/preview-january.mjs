// Local, disposable demo. Import the in-memory Blob mock before any API routes.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {mock} from 'node:test';
import {seedWriter} from '../test/cohort-fixture.mjs';
import {FOUNDING,NOVEMBER} from '../lib/cohorts.js';
import {issueSession,sessionCookie} from '../lib/admin-auth.js';
import {issueParticipant,participantCookie} from '../lib/participant-auth.js';

const {joinNext}=await import('../lib/next-cohort.js');
const {getStore}=await import('../lib/store.js');
const {adminFinances,recordPayout}=await import('../lib/community-store.js');
mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-24T18:00:00Z')});
const writer=await seedWriter('Sam Reyes',1,{missed:[5,8,12]});
const founder=await seedWriter('Jo Parker',2,{founding:true,missed:[1,3,4,14,23]});
const third=await seedWriter('Taylor Bell',3,{missed:[1,5,10,14,18]});
await seedWriter('Alex Diaz',4);
const founderOnly=await seedWriter('Morgan Grey',5,{founding:true,november:'skipped'});
await recordPayout(founderOnly.id,{sent:true,amountCents:15000,expectedVersion:null,paidOn:'2026-11-18'},FOUNDING);
const store=getStore();
const original=(await store.adminList(NOVEMBER)).find(person=>person.id===founder.id);
await store.setPayment(founder.id,true,original.paymentVersion,NOVEMBER,'rollover',12500);
await joinNext(founder);
const paid=(await adminFinances(NOVEMBER)).records.find(p=>p.id===third.id);
await recordPayout(third.id,{sent:true,amountCents:paid.projectedCents,expectedVersion:null,paidOn:'2026-12-23',reference:'Demo transfer'},NOVEMBER);

const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url)));
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml'};
const port=Number(process.env.PORT||4317);
const host='127.0.0.1:'+port;
const root=new URL('../public/',import.meta.url);
function redirect(res,url){
  res.writeHead(307,{Location:url});
  res.end();
}
createServer(async(req,res)=>{
  try {
    res.setHeader('Cache-Control','no-store');
    if(req.headers.host!==host){res.writeHead(403);return res.end();}
    const {pathname}=new URL(req.url,'http://'+host);
    if(pathname==='/preview/writer'||pathname==='/preview/founder'||pathname==='/preview/free'){
      const person=pathname.endsWith('/founder')?founderOnly:writer;
      res.setHeader('Set-Cookie',participantCookie(issueParticipant(person.id,'demo')));
      return redirect(res,pathname==='/preview/free'?'/cohort?cohort=november-2026':'/extend');
    }
    if(pathname==='/preview/admin'||pathname==='/preview/renewals'||pathname==='/preview/emails'){
      res.setHeader('Set-Cookie',sessionCookie(issueSession()));
      if(pathname==='/preview/emails')return redirect(res,'/admin?cohort=january-2027&view=emails');
      return redirect(res,pathname.endsWith('/admin')?'/admin?cohort=november-2026&view=payouts':'/admin?cohort=january-2027&view=extensions');
    }
    const rule=config.redirects.find(r=>r.source===pathname);
    if(rule)return redirect(res,rule.destination);
    if(/^\/api\/(participant|admin-session|admin-signups|admin-payment|admin-enrollment|admin-welcome|admin-cohort-emails|signup|photo)$/.test(pathname)){
      if(req.method!=='GET'){
        if(req.headers.origin!=='http://'+host){res.writeHead(403);return res.end();}
        req.headers.origin='https://'+host;
        let body='';
        for await(const chunk of req)body+=chunk;
        req.body=body;
      }
      res.status=code=>{res.statusCode=code;return res;};
      res.send=bytes=>res.end(bytes);
      res.json=body=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(body));};
      const {default:handler}=await import('..'+pathname+'.js');
      return await handler(req,res);
    }
    const path=config.rewrites.find(r=>r.source===pathname)?.destination|| (pathname==='/'?'/index.html':pathname);
    const file=new URL('.'+path,root);
    const type=types[extname(path)];
    if(!file.href.startsWith(root.href)||!type){res.writeHead(404);return res.end();}
    let body=await readFile(file,'utf8');
    if(type==='text/html'){
      const banner='<div style="background:#203e8a;color:white;text-align:center;padding:6px;font:12px sans-serif">Local preview · Sample data · Dec 24, 2026 · No real payments or emails</div>';
      body=path==='/cohort/index.html'?body.replace('<main>','<main>'+banner):body.replace(/<body[^>]*>/,tag=>tag+banner);
    }
    // Never direct a demo visitor to a real payment profile.
    body=body.replaceAll('https://venmo.com/Raye-Schiller','#demo-only');
    res.setHeader('Content-Type',type+'; charset=utf-8');
    res.end(body);
  }catch(error){
    console.error(error.message);
    res.writeHead(500);res.end('Preview error');
  }
}).listen(port,'127.0.0.1',()=>console.log('Demo — http://'+host+'/preview/writer and http://'+host+'/preview/admin'));
