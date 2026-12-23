import {NOVEMBER, JANUARY, cohortQuery, selectedCohort} from '../cohorts.js';
const $=s=>document.querySelector(s);let model=null,busy=false;
const cohort=selectedCohort(new URLSearchParams(location.search));
const query=cohortQuery(cohort);
const params=new URLSearchParams(location.hash.slice(1));
let reset=params.has('reset'),linkId=params.get(reset?'reset':'setup'),access=params.get('token');
if(linkId||access||reset)history.replaceState(null,'',location.pathname+location.search);
function message(selector,text,error=false){const e=$(selector);e.textContent=text;e.className=text?(error?'error':'notice'):'';}
async function api(data){
 const r=await fetch('/api/participant'+(data?.action==='join-next'?cohortQuery(JANUARY):query),{...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{}),credentials:'same-origin',cache:'no-store'});
 let result;try{result=await r.json();}catch{throw Error('Could not connect. Please refresh and try again.');}
 if(!r.ok){const e=Error(result.error||'Could not complete the request.');e.status=r.status;throw e;}return result;
}
const setupHelp=$('#setup-help').textContent;
function loginView(){
 $('#reset-panel').hidden=true;
 $('#identifier-field').hidden=false;$('#identifier').required=true;
 $('#confirm-field').hidden=true;$('#confirm-password').required=false;
 $('#login-title').innerHTML=cohort===JANUARY?'Write with us<br>in <em class="zine-highlight">January.</em>':'Your writing<br><em class="zine-highlight">era awaits.</em>';
 $('#login-intro').textContent=cohort===JANUARY?'January 1–30, 2027. Sign in with your existing email or phone and password to extend or open your cohort.':'Use the email or phone number from your signup and your password.';
 $('#password-label').textContent='PASSWORD';$('#password').autocomplete='current-password';
 $('#login-button').textContent=cohort===JANUARY?'SIGN IN TO CONTINUE ↗':'LET’S WRITE ↗';$('#forgot-password').hidden=false;
 $('#forgot-password').textContent='Forgot password?';
 $('#setup-help').textContent=setupHelp;
 model=null;$('#next-panel').hidden=true;$('#challenge-panel').hidden=true;$('#login-panel').hidden=false;$('#logout').hidden=true;$('#calendar').replaceChildren();
}
function showResetRequest(){
 if(busy)return;
 const identifier=$('#identifier').value.trim();
 linkId=access=null;reset=false;
 $('#password').value='';$('#confirm-password').value='';
 message('#login-status','');message('#reset-status','');
 $('#login-panel').hidden=true;$('#reset-panel').hidden=false;
 if(identifier.includes('@'))$('#reset-email').value=identifier;
 $('#reset-email').focus();
}
$('#forgot-password').addEventListener('click',showResetRequest);
$('#back-to-login').addEventListener('click',()=>{
 loginView();
 $('#forgot-password').focus();
});
$('#reset-form').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget,button=form.querySelector('button');
 button.disabled=true;$('#back-to-login').disabled=true;
 message('#reset-status','Sending request…');
 try{
  await api({action:'request-password-reset',email:$('#reset-email').value});
  message('#reset-status','If an account matches that email, a reset link is on its way. Check your inbox and spam folder.');
 }catch(error){message('#reset-status',error.message,true);}
 finally{button.disabled=false;$('#back-to-login').disabled=false;}
});
function dayLabel(value){const [year,month,day]=value.split('-');return new Date(Date.UTC(+year,+month-1,+day)).toLocaleDateString(undefined,{month:'short',day:'numeric',timeZone:'UTC'});}
function renderNext(){
 const next=model.next;
 if(cohort===NOVEMBER && next.novemberEnrolled){location.replace('/cohort'+query+(location.hash==='#results'?'#results':''));return;}
 if(next.enrolled){location.replace('/cohort'+cohortQuery(JANUARY));return;}
 $('#login-panel').hidden=true;
 $('#challenge-panel').hidden=true;
 $('#next-panel').hidden=false;
 $('#logout').hidden=false;
 $('#november-link').hidden=!next.novemberEnrolled;
 $('#free-link').hidden=!next.novemberEnrolled||!next.open;
 $('#founding-link').hidden=!next.foundingEnrolled;
 $('#new-writer-link').hidden=next.requested||next.canJoin||!next.open;
 $('#renewal-details').hidden=$('#join-next').hidden=$('#renewal-help').hidden=!next.canJoin;
 $('#venmo-link').hidden=!next.requested||next.paid||!next.open;
 message('#renewal-error','');
 const title=$('#renewal-title');
 const status=$('#next-status');
 if(next.paid){
  title.textContent='Stake received.';
  status.textContent='Raye confirmed your January payment. You’ll get an email once you’re enrolled.';
 }else if(!next.open){
  title.textContent='Signups closed.';
  status.textContent=next.requested?'Your request is on file. Check with Raye about your spot before sending money.':'January registration has closed.';
 }else if(next.requested){
  title.innerHTML='Request <em class="zine-highlight">saved.</em>';
  status.textContent='Send $150 to @Raye-Schiller on Venmo for January. If you’ve already sent it, you’re all set. Raye will confirm your spot by email.';
 }else if(next.canJoin){
  $('#payout-status').hidden=!next.novemberEnrolled;
  $('#payout-status').textContent=next.novemberPaidBack?'Raye has sent your November payout on Venmo. Your November balance is $0.':'Raye will return your full November balance on Venmo whether you extend or sit this one out.';
  title.innerHTML='Another <em class="zine-highlight">30 days?</em>';
  status.textContent=next.novemberEnrolled?
    'That’s a wrap on November, '+model.person.name+'! Want to keep writing with us starting January 1?':
    'Welcome back, '+model.person.name+'! Want to join us again starting January 1?';
 }else{
  title.textContent='January cohort';
  status.textContent='To renew, sign in with your founding or November account. New here? Use the signup link below.';
 }
}
$('#join-next').addEventListener('click',async()=>{
 if(busy||!model?.next?.canJoin)return;
 busy=true;
 const button=$('#join-next');
 button.disabled=true;button.textContent='SAVING…';
 try{
  model.next=await api({action:'join-next'});
  renderNext();
 }catch(error){
  if(error.status===401)loginView();
  message(error.status===401?'#login-status':'#renewal-error',error.message,true);
 }finally{busy=false;button.disabled=false;button.textContent='REQUEST MY JANUARY SPOT ↗';}
});
function render(){
 if(model.next){renderNext();return;}
 if(model.enrolled&&model.paid){location.replace('/cohort');return;}
 $('#login-panel').hidden=true;$('#challenge-panel').hidden=false;$('#logout').hidden=false;
 $('#greeting').textContent=model.person.name.toUpperCase()+' / FOUNDING COHORT';
 $('#schedule').textContent=model.schedule.startDate?dayLabel(model.schedule.startDate)+' – '+dayLabel(model.endDate)+' · Daily deadline: midnight '+model.schedule.timezone:'Challenge schedule is being confirmed.';
 const done=new Set(model.completed.map(c=>c.date));const todayDone=done.has(model.today);
 $('#completed-count').textContent=model.completed.length+' / 30';$('#protected-stake').textContent='$'+model.completed.length*5;
 const active=model.phase==='active'&&model.enrolled&&model.paid;
 $('#checkin-form').hidden=!active||todayDone;$('#checkin-card').classList.toggle('done',todayDone);
 $('#day-label').textContent=model.day?'DAY '+model.day+' OF 30':'YOUR CHALLENGE';
 $('#checkin-title').textContent=todayDone?'Look at you showing up. See you tomorrow.':model.phase==='ended'?'Thirty days. Look at you.':active?'Ten little minutes. You’ve got this.':'Your next chapter is waiting.';
 $('#deadline').textContent=todayDone?'Your '+dayLabel(model.today)+' check-in is saved.':active?'Check in before midnight in '+model.schedule.timezone+'. Check-ins apply to today only.':'';
 let notice='';
 if(!model.enrolled||!model.paid)notice='Your signup is linked. Raye needs to confirm your payment and enroll you before you can check in.';
 else if(model.phase==='unconfigured')notice='You’re enrolled. The shared start date and timezone will appear here once confirmed.';
 else if(model.phase==='upcoming')notice='You’re enrolled. Everyone starts on '+dayLabel(model.schedule.startDate)+'. Come back then for day one.';
 else if(model.phase==='ended')notice='This 30-day challenge has ended. Your saved writing record is below.';
 message('#notice',notice);$('#wrote').checked=false;
 const calendar=$('#calendar');calendar.replaceChildren();
 for(const [i,date] of model.dates.entries()){
  const state=done.has(date)?'done':date===model.today?'today':date<model.today?'missed':'upcoming';
  const cell=document.createElement('div');cell.className='day '+state;cell.setAttribute('role','listitem');
  const label=document.createElement('strong');label.textContent='DAY '+(i+1)+(state==='done'?' ✓':'');
  const when=document.createElement('span');when.textContent=dayLabel(date);
  const status=document.createElement('span');status.textContent=state==='done'?'WRITING SAVED':state==='today'?'TODAY':state==='missed'?'NO CHECK-IN':'UPCOMING';cell.append(label,when,status);calendar.append(cell);
 }
}
async function refresh(){try{model=await api();if($('#reset-panel').hidden)render();}catch(e){if(!$('#reset-panel').hidden)return;if(e.status===401)loginView();else message(model?'#checkin-status':'#login-status',e.message,true);}}
$('#login-form').addEventListener('submit',async event=>{
 event.preventDefault();if(busy)return;
 const password=$('#password').value;
 if(linkId&&password!==$('#confirm-password').value){message('#login-status','Passwords do not match.',true);return;}
 busy=true;$('#login-button').disabled=true;message('#login-status',reset?'Saving your new password…':'Signing in…');
 try{await api(linkId?{action:reset?'reset-password':'activate',id:linkId,token:access,password}:{action:'login',identifier:$('#identifier').value,password});linkId=access=null;reset=false;$('#password').value='';$('#confirm-password').value='';message('#login-status','');await refresh();}
 catch(e){message('#login-status',e.message,true);}finally{busy=false;$('#login-button').disabled=false;}
});
$('#checkin-form').addEventListener('submit',async event=>{
 event.preventDefault();if(busy)return;busy=true;const button=$('#checkin-form button');button.disabled=true;message('#checkin-status','Saving your check-in…');
 try{await api({action:'checkin',wrote:$('#wrote').checked});await refresh();message('#checkin-status','Check-in saved. You protected today’s $5.');$('#checkin-card').scrollIntoView({block:'center',behavior:'smooth'});}
 catch(e){message('#checkin-status',e.message,true);}finally{busy=false;button.disabled=false;}
});
$('#logout').addEventListener('click',async()=>{try{await api({action:'logout'});loginView();message('#login-status','Signed out.');}catch(e){message('#checkin-status',e.message,true);}});
$('#refresh').addEventListener('click',refresh);
if(linkId&&access){
 $('#login-title').textContent=reset?'Choose a new password.':'YOUR ACCOUNT. YOUR COMMITMENT.';
 $('#login-intro').textContent=reset?'Use at least 10 characters. You’ll be signed in after you save.':'Your private link connects this account to your existing signup. Create a password, then log in with either signup email or phone.';
 $('#identifier-field').hidden=true;$('#identifier').required=false;
 $('#password').autocomplete='new-password';$('#password-label').textContent=reset?'NEW PASSWORD':'CREATE PASSWORD (10+ CHARACTERS)';
 $('#confirm-field').hidden=false;$('#confirm-password').required=true;
 $('#login-button').textContent=reset?'SAVE NEW PASSWORD':'CREATE MY LOGIN ↗';
 $('#forgot-password').hidden=!reset;$('#forgot-password').textContent=reset?'Request a new reset link':'Forgot password?';
 $('#setup-help').textContent=reset?'This link expires after one hour and can be used once.':'This setup link expires after 72 hours and can be used once.';
}else if(reset)showResetRequest();
else{linkId=access=null;loginView();refresh();}
