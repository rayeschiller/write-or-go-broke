import {FOUNDING, NOVEMBER, JANUARY, selectedCohort} from '../cohorts.js';
import {emailPanel} from './cohort-emails.js';
const $=selector=>document.querySelector(selector);
const queryParams = new URLSearchParams(location.search);
const current = selectedCohort(queryParams, JANUARY);
const november = current === NOVEMBER;
const january = current === JANUARY;
const showExtensions = current !== FOUNDING && queryParams.get('view') === 'extensions';
const showPayouts = november && queryParams.get('view') === 'payouts';
const showEmails = january && queryParams.get('view') === 'emails';
const foundingExtensions = november && showExtensions;
const renewalsView = january && showExtensions;
const requestTime = new Intl.DateTimeFormat('en-US', {
  month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',
  timeZone:'America/Los_Angeles',timeZoneName:'short'
});
let renewalIndex = new Map();
const financeCohort = foundingExtensions ? FOUNDING : current;
const extensionsLink = november ? '#november-extensions-link' : '#extension-requests-link';
const activeRoster = showEmails ? '#cohort-emails-link' : showPayouts ? '#november-payouts-link' : showExtensions ? extensionsLink :
  january ? '#january-roster-link' : november ? '#november-roster-link' : '#founding-roster-link';
$(activeRoster).setAttribute('aria-current', 'page');

if (showExtensions) {
  $('#total-label').textContent = 'EXTENSION REQUESTS';
  $('#search').placeholder = 'Find a returning writer…';
}
if (renewalsView) {
  $('#total-label').textContent = 'RENEWAL REQUESTS';
  $('#request-date-heading').textContent = 'REQUESTED / PREVIOUS COHORT';
  $('#roster').setAttribute('aria-label','January renewal requests');
  $('[data-filter=paid]').hidden = true;
  $('[data-filter=ready]').hidden = false;
  $('[data-filter=unpaid]').textContent = 'Awaiting payment';
}
if (foundingExtensions) {
  $('#finance-title').textContent = 'FOUNDING COHORT BALANCES';
  $('#finance-panel').open = true;
  $('#request-date-heading').textContent = 'REQUEST / FOUNDING BALANCE';
}
if (current !== FOUNDING) {
  const label = november ? 'November' : 'January';
  $('#admin-cohort-label').textContent = label.toUpperCase() + ' COHORT / ADMIN';
  $('#roster-title').textContent = label + (renewalsView ? ' renewals' : showExtensions ? ' extensions' : ' signups');
  $('#enrolled-cohort').textContent = label + ' cohort';
  $('#payment-total-label').textContent = 'STAKE CONFIRMED';
  $('#schedule-form').hidden = true;
  $('#payment-note').textContent = november ?
    'The November stake and the final payout are tracked separately. Record returned balances under November Venmo payouts.' :
    'January requires a fresh $150 on Venmo. Mark it received, then enroll the writer. November payouts are tracked separately.';
}
const emails = showEmails ? emailPanel(api, current) : null;
if (showEmails) {
  $('#roster-panel').hidden = $('#finance-panel').hidden = $('#payment-note').hidden = true;
  $('#roster-title').textContent = 'Cohort emails';
}
if (showPayouts) {
  $('#roster-panel').hidden = true;
  $('#payment-note').hidden = true;
  $('#roster-title').textContent = 'Venmo payouts';
  $('#finance-title').textContent = 'NOVEMBER 22 – DECEMBER 21, 2026';
  $('#finance-note').textContent = 'Send each writer their final return on Venmo, then record it here. This tracker never sends money. January payments are separate.';
  $('#finance-panel').open = true;
  $('#finance-refresh').hidden = true;
}
let finance = null, payoutFilter = 'all', selectedPayout = null;
let signups=[],filter='all',loading=false,scheduleVersion=null;
let foundingFinance = null;
let foundingBalances = new Map();
let balanceError = '';
let financeLoading = false;
const money=value=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(value);
const moneyExact=cents=>(cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
function date(value){if(!value)return '';const d=new Date(value);return Number.isNaN(d.getTime())?'':d.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});}
function phone(value){return String(value).replace(/^\+1(\d{3})(\d{3})(\d{4})$/,'($1) $2-$3');}
function node(tag,text,className){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;}
function message(selector,text,error=false){const el=$(selector);el.textContent=text;el.className=text?(error?'status-error':'status-ok'):'';}
async function api(path,options={},cohort=current){
  const scoped=cohort!==FOUNDING&&path!=='/api/admin-session';
  const response=await fetch(scoped?path+(path.includes('?')?'&':'?')+'cohort='+encodeURIComponent(cohort):path,{...options,credentials:'same-origin',cache:'no-store'});
  let data;try{data=await response.json();}catch{throw Error('Unexpected response. Please refresh and try again.');}
  if(response.status===401 && path!=='/api/admin-session'){showLogin();throw Error('Please sign in again.');}
  if(!response.ok)throw Error(data.error||'Could not complete that request. Try again.');
  return data;
}
function welcomeNotice(result){
 if(result?.status==='sent')return ' Welcome email sent.';
 if(result?.status==='already_sent')return ' Welcome email was already sent.';
 return result?.message?' '+result.message:'';
}
function showLogin(){
  emails?.reset();
  renewalIndex.clear();
  foundingBalances.clear();
  foundingFinance=null;
  $('#extension-requests-link').textContent='January renewals';
  finance=null;selectedPayout=null;$('#payout-dialog').close();$('#finance-records').replaceChildren();$('#payout-overview').hidden=true;
  signups=[];$('#roster').replaceChildren();$('#dashboard').hidden=true;$('#login').hidden=false;$('#logout').hidden=true;}
function matchesPaymentFilter(person) {
  if (filter === 'ready') return person.paid && !person.enrolled;
  if (filter === 'paid') return person.paid;
  if (filter === 'unpaid') return !person.paid;
  if (filter === 'enrolled') return person.enrolled;
  return true;
}

function updateRenewalCount(renewals) {
  const pending = renewals.filter(person => !person.enrolled).length;
  $('#extension-requests-link').textContent = 'January renewals (' + pending + ' pending)';
}

async function loadRenewalIndex() {
  if (january) return;
  try {
    const {renewals} = await api('/api/admin-signups?view=renewals',{},JANUARY);
    renewalIndex = new Map(renewals.map(person => [person.id, person]));
    updateRenewalCount(renewals);
    message('#renewal-sync-error','');
  } catch (error) {
    renewalIndex.clear();
    $('#extension-requests-link').textContent = 'January renewals';
    message('#renewal-sync-error','January renewal status could not load. Refresh to try again.',true);
  }
}

function showRenewal(container, person) {
  const renewal = renewalIndex.get(person.id);
  if (!renewal || !renewal.accountSignupCreatedAt || renewal.accountSignupCreatedAt !== person.accountSignupCreatedAt) return;
  const state = renewal.enrolled ? 'Enrolled' : renewal.paid ? 'Ready to enroll' : 'Awaiting payment';
  container.append(node('div','January renewal · ' + state,'renewal-badge'));
}

function render() {
  const extensions = signups.filter(person => person.source === 'returning');
  const records = showExtensions ? extensions : signups;
  const paid = records.filter(person => person.paid).length;
  if (january) updateRenewalCount(extensions);
  if (november) {
    const pending = extensions.filter(person => !person.enrolled).length;
    $(extensionsLink).textContent = 'November extensions (' + pending + ' pending)';
  }
  $('#total').textContent = records.length;
  $('#received').textContent = money(paid * 150);
  $('#paid-count').textContent = paid + (paid === 1 ? ' stake confirmed' : ' stakes confirmed');
  $('#unpaid').textContent = records.length - paid;
  $('#enrolled-count').textContent = records.filter(person => person.enrolled).length;

  const search = $('#search').value.trim().toLowerCase();
  const rows = records.filter(person => {
    const searchableFields = [person.name, person.email, person.phone, phone(person.phone)];
    return matchesPaymentFilter(person) && searchableFields.some(value =>
      String(value || '').toLowerCase().includes(search)
    );
  });

  const countLabel = renewalsView ? 'renewal requests' : showExtensions ? 'extension requests' : 'signups';
  $('#result-count').textContent = rows.length + ' of ' + records.length + ' ' + countLabel;
  const roster = $('#roster');
  roster.replaceChildren();
  if (!rows.length) {
    const emptyMessage = records.length ? 'No ' + countLabel + ' match this search or filter.' :
      'No ' + countLabel + ' yet.';
    roster.append(node('div', emptyMessage, 'empty-state'));
    return;
  }
  for(const person of rows){
    const row=node('article',undefined,'person');row.setAttribute('role','listitem');
    const contact=node('div');contact.append(node('h2',person.name));const links=node('div',undefined,'contact');
    const email=node('a',person.email);email.href='mailto:'+person.email;
    const tel=node('a',phone(person.phone));tel.href='tel:'+person.phone;links.append(email,tel);if(person.socialProfile){const social=node('a',person.socialProfile.includes('instagram.com/')?'Instagram ↗':'TikTok ↗');social.href=person.socialProfile;social.target='_blank';social.rel='noopener noreferrer';links.append(social);}contact.append(links);
    const joined=node('div');
    if (january && person.requestedAt) {
      const prior = person.accountCohort === FOUNDING ?
        (person.renewedFrom === NOVEMBER ? 'Founding + November' : 'Founding cohort') : 'November cohort';
      joined.append(node('div','Renewal requested','renewal-badge'),
        node('div',requestTime.format(new Date(person.requestedAt)),'signup-date'),
        node('div',prior,'payment-date'));
    } else {
      joined.append(node('span',person.source==='returning'?'EXTENSION REQUESTED':'SIGNED UP','row-label'),node('span',date(person.createdAt),'signup-date'));
      if (!january) showRenewal(contact, person);
    }
    const rolloverCredit = person.rolloverCents ?? Math.min(15000, foundingBalances.get(person.id)?.projectedCents ?? 15000);
    if (november && person.source === 'returning') {
      joined.append(node('span', 'FOUNDING BALANCE', 'row-label'));
      const balance = foundingBalances.get(person.id);
      if (balance) {
        const estimated = foundingFinance.phase !== 'ended' || foundingFinance.unallocatedCents > 0;
        joined.append(
          node('strong', moneyExact(balance.projectedCents), 'request-balance'),
          node('span', estimated ? 'Projected · Current round still settling' : 'Final balance', 'payment-date')
        );
        const available = balance.payout?.sent ? 0 : balance.projectedCents;
        const credit = person.paid ? (person.method === 'rollover' ? rolloverCredit : 0) : person.rollover ? Math.min(15000, available) : 0;
        joined.append(
          node('div', 'Rollover toward November: ' + moneyExact(credit), 'payment-date'),
          node('div', (person.paid ? 'Venmo received: ' : 'Venmo top-up owed: ') + moneyExact(15000 - credit), 'payment-date'),
          node('div', 'Payout to writer: ' + moneyExact(Math.max(0, available - credit)), 'payment-date')
        );
        if (balance.payout?.sent) {
          joined.append(node('div', 'Paid back ' + moneyExact(balance.payout.amountCents) + ' · ' + date(balance.payout.recordedAt), 'payment-date'));
        }
      } else {
        joined.append(node('div', financeLoading ? 'Loading founding balance…' : balanceError || 'No founding balance found. Review the founding roster.', 'status-error'));
      }
    }
    const payment=node('div');payment.append(node('span','PAYMENT STATUS','row-label'),node('span',person.paid?(person.method==='rollover'?moneyExact(rolloverCredit)+' ROLLOVER':'$150 RECEIVED'):'NOT RECEIVED','badge'+(person.paid?' paid':'')));
    if (january && person.source === 'returning') {
      payment.append(node('div', person.paid ? 'January stake confirmed' : 'Fresh $150 Venmo payment needed', 'payment-date'));
    }
    if (november && person.source === 'returning') {
      const requestedFunding = foundingBalances.get(person.id)?.payout?.sent ? (person.paid ? 'Founding balance paid back' : 'Founding balance paid back · Fresh $150 payment needed') : person.rollover ? 'Requested: balance rollover' :
        person.rollover === false ? 'Requested: Venmo payment' : 'Funding preference not specified';
      payment.append(node('div', requestedFunding, 'payment-date'));
    }
    if (person.paid && person.method === 'rollover') {
      const topUp = 15000 - rolloverCredit;
      payment.append(node('div', moneyExact(topUp) + ' Venmo top-up confirmed', 'payment-date'));
    }
    if(person.paidAt)payment.append(node('div','Marked '+date(person.paidAt),'payment-date'));
    payment.append(node('span',person.enrolled?'CHALLENGE: ENROLLED':person.paid?'READY TO ENROLL':'NOT ENROLLED','badge enrollment'+(person.enrolled?' paid':'')));
    if(person.enrolledAt)payment.append(node('div','Enrolled '+date(person.enrolledAt),'payment-date'));
    if(person.enrolled)payment.append(node('div',(person.completedDays||0)+' / 30 days written'+(person.lastCheckin?' · Latest '+person.lastCheckin:''),'payment-date'));
    const action=node('div',undefined,'person-actions');const button=node('button',person.paid?'Undo payment mark':'Mark $150 received','payment-action'+(person.paid?' undo':''));
    button.type='button';button.setAttribute('aria-label',(person.paid?'Undo payment for ':'Mark $150 Venmo received from ')+person.name);
    const funding=async method=>{
      let rolloverCents;
      if(method==='rollover'){
        const balance = foundingBalances.get(person.id);
        if (!balance || balance.payout?.sent) { message('#dashboard-status','No founding balance is available for rollover. Refresh or confirm a fresh $150 payment.',true); return; }
        const suggestedCredit = Math.min(15000, balance.projectedCents);
        const input=window.prompt('How much of this writer’s final founding balance are you applying? Enter dollars, up to $150.',String(suggestedCredit / 100));
        if(input===null)return;
        rolloverCents=Math.round(Number(input.trim())*100);
        if(!/^\d+(\.\d{1,2})?$/.test(input.trim())||rolloverCents<1||rolloverCents>15000){
          message('#dashboard-status','Enter a rollover between $0.01 and $150.',true);return;
        }
        if(!window.confirm('Confirm '+moneyExact(rolloverCents)+' from the founding balance and '+moneyExact(15000-rolloverCents)+' received on Venmo.'))return;
      }
      for(const control of action.querySelectorAll('button'))control.disabled=true;row.classList.add('pending');button.textContent='Saving…';message('#dashboard-status','');
      try{
        const result=await api('/api/admin-payment',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:person.id,paid:!person.paid,expectedVersion:person.paymentVersion,...(current!==FOUNDING?{method,rolloverCents}:{})})});
        Object.assign(person,{method:result.payment.method,rolloverCents:result.payment.rolloverCents,paid:result.payment.paid,paidAt:result.payment.paidAt,enrolled:result.payment.enrolled,enrolledAt:result.payment.enrolledAt,cohortId:result.payment.cohortId,updatedAt:result.payment.updatedAt,paymentVersion:result.payment.paymentVersion});
        render();message('#dashboard-status',(person.paid?'Confirmed the $150 stake for '+person.name+'.':'Payment mark removed for '+person.name+'. Challenge enrollment is also cleared.')+welcomeNotice(result.welcome),['failed','review'].includes(result.welcome?.status));
      }catch(error){message('#dashboard-status',error.message,true);for(const control of action.querySelectorAll('button'))control.disabled=false;row.classList.remove('pending');button.textContent=person.paid?'Undo payment mark':'Mark $150 received';}
    };
    button.addEventListener('click',()=>funding('venmo'));
    action.append(button);
    if(november&&person.source==='returning'&&!person.paid&&!foundingBalances.get(person.id)?.payout?.sent){
      const rollover=node('button','Confirm rollover','payment-action');
      rollover.disabled=!foundingBalances.has(person.id)||foundingFinance?.phase!=='ended'||foundingFinance?.unallocatedCents>0;
      rollover.classList.add('rollover-action');rollover.type='button';rollover.addEventListener('click',()=>funding('rollover'));action.append(rollover);
    }
    if(november&&person.source==='returning'){
      const balance=foundingBalances.get(person.id);
      if (person.paid && person.method === 'rollover') {
        if (balance?.balanceCents || balance?.paidBack) {
          const details = node('a','Founding payouts ↗','payment-action invite');
          details.href = '/admin?cohort=november-2026&view=extensions#finance-panel';
          action.append(details);
        }
      } else if(balance){
        const paidBack=node('button',balance.payout?.sent?'Undo paid-back mark':'Mark founding balance paid back','payment-action invite');paidBack.type='button';
        paidBack.disabled=foundingFinance.phase!=='ended'||foundingFinance.unallocatedCents>0;
        paidBack.addEventListener('click',async()=>{
          const sent=!balance.payout?.sent;
          if(!window.confirm(sent?'Record that you already paid '+moneyExact(balance.projectedCents)+' back to '+person.name+'? They will need a fresh $150 payment to re-enroll. This does not send money.':'Undo the paid-back mark for '+person.name+'?'))return;
          paidBack.disabled=true;
          try{
            await api('/api/participant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'admin-payout',id:person.id,amountCents:balance.projectedCents,sent,expectedVersion:balance.payoutVersion})},'founding-cohort');
            await refresh();message('#dashboard-status',person.name+(sent?' — founding balance marked paid back. Fresh $150 payment needed for the next cohort.':' — paid-back mark removed.'));
          }catch(error){render();message('#dashboard-status',error.message,true);}
        });action.append(paidBack);
      }
    }
    if(person.paid){
      const enroll=node('button',person.enrolled?'Undo enrollment':'Enroll in challenge','payment-action enroll'+(person.enrolled?' undo':''));
      enroll.type='button';enroll.setAttribute('aria-label',(person.enrolled?'Undo challenge enrollment for ':'Enroll in challenge: ')+person.name);
      enroll.addEventListener('click',async()=>{
        for(const control of action.querySelectorAll('button'))control.disabled=true;
        row.classList.add('pending');enroll.textContent='Saving…';message('#dashboard-status','');
        try{
          const result=await api('/api/admin-enrollment',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:person.id,enrolled:!person.enrolled,expectedVersion:person.paymentVersion})});
          Object.assign(person,{paid:result.payment.paid,enrolled:result.payment.enrolled,enrolledAt:result.payment.enrolledAt,cohortId:result.payment.cohortId,updatedAt:result.payment.updatedAt,paymentVersion:result.payment.paymentVersion});
          render();message('#dashboard-status',(person.enrolled?person.name+' is enrolled in this cohort.':'Challenge enrollment removed for '+person.name+'. Payment remains received.')+welcomeNotice(result.welcome),['failed','review'].includes(result.welcome?.status));
        }catch(error){render();message('#dashboard-status',error.message,true);}
      });
      action.prepend(enroll);
    }
    if(person.enrolled){
      const welcome=node('button','Send / retry welcome email','payment-action invite');welcome.type='button';
      welcome.addEventListener('click',async()=>{
        welcome.disabled=true;
        try{const result=await api('/api/admin-welcome',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:person.id})});message('#dashboard-status',welcomeNotice(result.welcome).trim()||'No welcome email was sent. Confirm payment and enrollment first.',['failed','review'].includes(result.welcome?.status));}
        catch(error){message('#dashboard-status',error.message,true);}
        finally{welcome.disabled=false;}
      });action.append(welcome);
    }
    if(person.enrolled&&person.source!=='returning'){
      const invite=node('button','Create login / reset link','payment-action invite');invite.type='button';
      invite.addEventListener('click',async()=>{
        invite.disabled=true;invite.textContent='Creating link…';
        try{
          const result=await api('/api/participant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'admin-invite',id:person.id})});
          const panel=node('div',undefined,'invite-result');const info=node('p','Send this private, one-use link only to '+person.name+' at their signup contact. It expires in 72 hours.');
          const input=node('input');input.value=result.url;input.readOnly=true;input.setAttribute('aria-label','Private account setup link for '+person.name);
          const copy=node('button','Copy private link','secondary');copy.type='button';copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(input.value);copy.textContent='Copied ✓';}catch{input.focus();input.select();copy.textContent='Select and copy the link above';}});
          panel.append(info,input,copy);action.querySelector('.invite-result')?.remove();action.append(panel);invite.textContent='Create a fresh login link';
        }catch(error){message('#dashboard-status',error.message,true);invite.textContent='Create login / reset link';}
        finally{invite.disabled=false;}
      });action.append(invite);
    }
    if(person.enrolled){
      const edit=node('button','Edit check-ins','payment-action invite');edit.type='button';
      edit.addEventListener('click',async()=>{
        edit.disabled=true;
        try{const data=await api('/api/participant?action=admin-checkins&id='+person.id);action.querySelector('.checkin-editor')?.remove();
          const panel=node('form',undefined,'checkin-editor');const label=node('label','Challenge day');const select=node('select');select.setAttribute('aria-label','Challenge day for '+person.name);
          for(const day of data.dates){const option=new Option(day.date+' · '+(day.completed?'Checked in':'Not checked in'),day.date);option.disabled=!day.editable;select.append(option);}
          const opened=data.dates.filter(d=>d.editable);if(opened.length)select.value=opened.at(-1).date;
          const completeLabel=node('label');const completed=node('input');completed.type='checkbox';completeLabel.append(completed,document.createTextNode(' Completed at least 10 minutes'));
          const reason=node('input');reason.placeholder='Reason for correction';reason.maxLength=300;reason.required=true;reason.setAttribute('aria-label','Reason for check-in correction');
          const save=node('button','Save correction','secondary');save.type='submit';save.disabled=!opened.length;
          function sync(){completed.checked=data.dates.find(d=>d.date===select.value)?.completed||false;}select.addEventListener('change',sync);sync();
          panel.append(label,select,completeLabel,reason,save);action.append(panel);
          panel.addEventListener('submit',async event=>{event.preventDefault();save.disabled=true;try{const day=data.dates.find(d=>d.date===select.value);await api('/api/participant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'admin-checkin',id:person.id,date:day.date,completed:completed.checked,expectedVersion:day.version,reason:reason.value})});await refresh();message('#dashboard-status','Check-in corrected for '+person.name+'. Balances update with the correction.');}catch(error){message('#dashboard-status',error.message,true);save.disabled=false;}});
        }catch(error){message('#dashboard-status',error.message,true);}finally{edit.disabled=false;}
      });action.append(edit);
    }
    row.append(contact,joined,payment,action);roster.append(row);
  }
}
async function refresh(){
  if(loading)return;loading=true;$('#refresh').disabled=true;message('#dashboard-status','');
  try{
    if (showEmails) {
      if (!emails.canRefresh()) return;
      const data = await api('/api/admin-cohort-emails');
      emails.load(data);
      $('#extension-requests-link').textContent = 'January renewals (' + data.counts.pendingRenewals + ' pending)';
      $('#login').hidden = true;
      $('#dashboard').hidden = $('#logout').hidden = false;
      return;
    }
    if(showPayouts){
      await loadFinances();
      return;
    }
    const renewalTask = loadRenewalIndex();
    const financesTask = foundingExtensions ? loadFinances() : november ? loadFoundingBalances() : Promise.resolve();
    const data=await api('/api/admin-signups');
    signups=data.signups;
    $('#login').hidden=true;$('#dashboard').hidden=false;$('#logout').hidden=false;render();
    await Promise.all([loadSchedule(), financesTask, renewalTask]);render();
    $('#sync-time').textContent='Updated '+new Date().toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
  }catch(error){message($('#dashboard').hidden?'#login-status':showEmails?'#email-feedback':'#dashboard-status',error.message,true);}
  finally{loading=false;$('#refresh').disabled=false;}
}
async function login(key){
  const button=$('#login-form button');button.disabled=true;$('#login-status').textContent='Signing in…';
  try{await api('/api/admin-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key})});$('#access-key').value='';message('#login-status','');await refresh();}
  catch(error){message('#login-status',error.message,true);}
  finally{button.disabled=false;}
}
$('#login-form').addEventListener('submit',event=>{event.preventDefault();login($('#access-key').value.trim());});
$('#logout').addEventListener('click',async()=>{try{await api('/api/admin-session',{method:'DELETE'});showLogin();message('#login-status','Signed out.');}catch(error){message('#dashboard-status',error.message,true);}});
$('#refresh').addEventListener('click',refresh);$('#search').addEventListener('input',render);
for(const button of document.querySelectorAll('[data-filter]'))button.addEventListener('click',()=>{filter=button.dataset.filter;for(const item of document.querySelectorAll('[data-filter]'))item.setAttribute('aria-pressed',String(item===button));render();});
const params=new URLSearchParams(location.hash.slice(1));const key=params.get('key');
if(key){history.replaceState(null,'',location.pathname+location.search);login(key);}
else refresh();

async function loadSchedule(){
 try{const result=await api('/api/participant?action=admin-settings');const schedule=result.settings;scheduleVersion=schedule.version;
 if(schedule.startDate)$('#start-date').value=schedule.startDate;$('#timezone').value=schedule.timezone||'';
 $('#schedule-status').textContent=schedule.startDate?schedule.startDate+' · Midnight '+schedule.timezone:'Choose a timezone and save the October 19 start before participants can check in.';
 }catch(error){message('#schedule-status',error.message,true);}
}
$('#schedule-form').addEventListener('submit',async event=>{
 event.preventDefault();const button=$('#schedule-form button');button.disabled=true;
 try{await api('/api/participant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'admin-settings',startDate:$('#start-date').value,timezone:$('#timezone').value,expectedVersion:scheduleVersion})});await loadSchedule();}
 catch(error){message('#schedule-status',error.message,true);}finally{button.disabled=false;}
});

async function loadFoundingBalances(){
  try{foundingFinance=await api('/api/participant?action=admin-finances',{},'founding-cohort');foundingBalances=new Map(foundingFinance.records.map(p=>[p.id,p]));balanceError='';}
  catch(error){foundingFinance=null;foundingBalances=new Map();balanceError=error.message;}
}
$('#finance-refresh').addEventListener('click', loadFinances);
async function loadFinances() {
  financeLoading = true;
  $('#finance-refresh').disabled = true;
  message('#finance-status', 'Loading balances…');
  try {
    [finance] = await Promise.all([
      api('/api/participant?action=admin-finances', {}, financeCohort),
      foundingExtensions ? null : loadRenewalIndex()
    ]);
    if (showPayouts) {
      $('#login').hidden = true;
      $('#dashboard').hidden = false;
      $('#logout').hidden = false;
    }
    if (foundingExtensions) {
      foundingFinance = finance;
      foundingBalances = new Map(finance.records.map(person => [person.id, person]));
      balanceError = '';
    }
    if (finance.unallocatedCents) {
      message('#finance-status', moneyExact(finance.unallocatedCents) + ' in unallocated pools. Resolve these before recording payouts.', true);
    } else {
      message('#finance-status', finance.phase === 'ended' ? '' : 'Projected balances. Final payouts open after day 30.');
    }
    renderFinances();
  } catch (error) {
    if (foundingExtensions) {
      foundingFinance = null;
      foundingBalances.clear();
      balanceError = error.message;
    }
    message($('#dashboard').hidden ? '#login-status' : '#finance-status', error.message, true);
  } finally {
    financeLoading = false;
    $('#finance-refresh').disabled = false;
    if (foundingExtensions) render();
  }
}

function paymentDate(payout) {
  if (!payout.paidOn) return 'Recorded ' + date(payout.recordedAt);
  const day = new Date(payout.paidOn + 'T12:00:00Z');
  return 'Sent ' + day.toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric', timeZone:'UTC'});
}

function renderFinances() {
  if (!finance) return;
  const settled = finance.phase === 'ended' && !finance.unallocatedCents;
  const overview = settled && financeCohort !== FOUNDING;
  $('#payout-overview').hidden = !overview;
  if (overview) {
    const paid = finance.records.filter(person => person.paidBack);
    const owed = finance.records.filter(person => person.balanceCents > 0);
    const count = n => n + (n === 1 ? ' writer' : ' writers');
    $('#outstanding-total').textContent = moneyExact(owed.reduce((sum, p) => sum + p.balanceCents, 0));
    $('#outstanding-count').textContent = count(owed.length);
    $('#returned-total').textContent = moneyExact(paid.reduce((sum, p) => sum + p.returnedCents, 0));
    $('#returned-count').textContent = count(paid.length);
  }
  const records = $('#finance-records');
  records.replaceChildren();
  const search = $('#payout-search').value.trim().toLowerCase();
  for (const person of finance.records) {
    const {paidBack, payout} = person;
    if (overview) {
      if (payoutFilter === 'paid' && !paidBack || payoutFilter === 'owed' && !person.balanceCents) continue;
      if (![person.name, person.email, payout?.reference].some(text => (text || '').toLowerCase().includes(search))) continue;
    }
    const row = node('div', undefined, 'finance-row');
    const info = node('div');
    info.append(node('strong', person.name), node('p', person.email, 'payout-contact'),
      node('p', (settled ? 'Final return ' : 'Projected return ') + moneyExact(person.projectedCents) +
        ' · Lost ' + moneyExact(person.lostCents) + ' · Earned ' + moneyExact(person.earnedCents)));
    if (financeCohort !== JANUARY) showRenewal(info, person);
    if (person.appliedToNovemberCents) {
      info.append(node('p', moneyExact(person.appliedToNovemberCents) + ' applied to November', 'payout-receipt'));
    }
    if (paidBack) {
      info.append(node('p', paymentDate(payout) + (payout.reference ? ' · ' + payout.reference : '') + ' · $0.00 remaining', 'payout-receipt'));
    }
    if (payout?.events?.length) {
      const history = node('details', undefined, 'payout-history');
      history.append(node('summary', 'Record history'));
      for (const event of payout.events.toReversed()) {
        const description = event.sent ? paymentDate(event) + ' · ' + moneyExact(event.amountCents) +
          (event.reference ? ' · ' + event.reference : '') : 'Payout mark removed';
        history.append(node('p', description + ' · Logged ' + new Date(event.recordedAt).toLocaleString()));
      }
      info.append(history);
    }
    const amount = node('div', undefined, 'payout-amount');
    amount.append(node('span', paidBack ? 'PAID BACK' : !settled ? 'PROJECTED' : person.balanceCents ? 'STILL OWED' : 'NO PAYOUT DUE', 'badge' + (paidBack ? ' paid' : '')),
      node('strong', moneyExact(paidBack ? person.returnedCents : person.balanceCents)));
    const mark = node('button', paidBack ? 'Undo payout mark' : 'Record Venmo payout', 'secondary');
    mark.disabled = !settled || (!paidBack && !person.balanceCents);
    if (person.appliedToNovemberCents && !paidBack && !person.balanceCents) mark.textContent = 'Rollover recorded';
    mark.setAttribute('aria-label', mark.textContent + ' for ' + person.name);
    mark.addEventListener('click', async () => {
      if (!paidBack) {
        selectedPayout = person;
        $('#payout-form').reset();
        $('#payout-person').textContent = person.name + ' · ' + moneyExact(person.balanceCents) + (person.appliedToNovemberCents ? ' remaining after rollover' : '');
        $('#payout-contact').textContent = person.email;
        $('#paid-on').value = $('#paid-on').max = finance.today;
        message('#payout-error','');
        $('#payout-dialog').showModal();
        return;
      }
      if (!window.confirm('Undo the ' + moneyExact(payout.amountCents) + ' payout mark for ' + person.name + '? This only changes your records.')) return;
      mark.disabled = true;
      try { await savePayout(person, false); }
      catch (error) { message('#finance-status', error.message, true); mark.disabled = false; }
    });
    row.append(info, amount, mark);
    records.append(row);
  }
  if (!records.childElementCount) records.append(node('p', 'No matching payouts.', 'empty-state'));
}

async function savePayout(person, sent) {
  const result = await api('/api/participant', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
      action:'admin-payout', id:person.id, amountCents:sent ? person.balanceCents : person.returnedCents,
      sent, expectedVersion:person.payoutVersion,
      ...(sent ? {paidOn:$('#paid-on').value, reference:$('#venmo-reference').value} : {})
    })
  }, financeCohort);
  const payout = result.payout;
  Object.assign(person, {
    payout, payoutVersion:payout.payoutVersion, paidBack:payout.sent,
    balanceCents:payout.sent ? 0 : payout.amountCents, returnedCents:payout.sent ? payout.amountCents : 0
  });
  renderFinances();
  if (foundingExtensions) render();
  message('#finance-status', (sent ? 'Recorded ' + moneyExact(payout.amountCents) + ' paid back to ' : 'Removed the payout mark for ') + person.name + '.');
}

$('#payout-search').addEventListener('input', renderFinances);
for (const button of document.querySelectorAll('[data-payout-filter]')) {
  button.addEventListener('click', () => {
    payoutFilter = button.dataset.payoutFilter;
    for (const other of document.querySelectorAll('[data-payout-filter]')) other.setAttribute('aria-pressed', String(button === other));
    renderFinances();
  });
}
$('#cancel-payout').addEventListener('click', () => $('#payout-dialog').close());
$('#payout-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('#payout-form button[type=submit]');
  button.disabled = true;
  $('#cancel-payout').disabled = true;
  message('#payout-error', 'Saving…');
  try {
    await savePayout(selectedPayout, true);
    $('#payout-dialog').close();
  } catch (error) { message('#payout-error', error.message, true); }
  finally { button.disabled = false; $('#cancel-payout').disabled = false; }
});
