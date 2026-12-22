import {JANUARY, cohortQuery} from './cohorts.js';
import {normalizeSocialProfile} from './social-profile.js';
const signup=document.querySelector('#signup');
const staging=location.hostname.startsWith('write-or-go-broke-staging');
if(staging)document.querySelector('#staging-payment-note').hidden=false;
fetch('/api/signup'+cohortQuery(JANUARY),{cache:'no-store'})
  .then(response=>response.ok?response.json():null)
  .then(status=>{
    if(status?.open===false){
      signup.hidden=true;
      document.querySelector('#signup-closed').hidden=false;
    }
  })
  .catch(()=>{});

function normalizePhone(value){
  if(!/^\+?[\d\s().-]+$/.test(value.trim()))return '';
  let digits=value.replace(/\D/g,'');
  if(digits.length===11 && digits.startsWith('1'))digits=digits.slice(1);
  return /^[2-9]\d{9}$/.test(digits)?'+1'+digits:'';
}
const socialInput=signup.elements.socialProfile;
socialInput.addEventListener('input',()=>socialInput.setCustomValidity(''));
signup.addEventListener('submit',async event=>{
  event.preventDefault();
  const status=document.querySelector('#form-status'),button=signup.querySelector('button');
  const data=Object.fromEntries(new FormData(signup));
  data.phone=normalizePhone(data.phone);
  if(!data.phone){status.textContent='Enter your 10-digit US phone number.';document.querySelector('#phone').focus();return;}
  data.socialProfile=normalizeSocialProfile(data.socialProfile);
  if(!data.socialProfile){socialInput.setCustomValidity('Add a link to your Instagram or TikTok profile.');socialInput.reportValidity();return;}
  data.cohort=JANUARY;data.consent=signup.elements.consent.checked;data.sms=signup.elements.sms.checked;
  button.disabled=true;signup.setAttribute('aria-busy','true');status.dataset.state='pending';status.textContent='Saving your spot…';
  try{const response=await fetch('/api/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw Error(result.error||'Could not save your spot. Please try again.');signup.innerHTML='<div class="signup-success" tabindex="-1"><span class="success-check" aria-hidden="true">✓</span><div class="section-label">JANUARY COHORT</div><h3>Check your<br>next step.</h3><p>The next round starts <strong>January 1, 2027</strong>. Founding and November writers, <a href="/extend">sign in to request your renewal</a> before paying. Your request is saved only when you confirm it there.</p><p class="venmo-next">Send <strong>$150</strong> on Venmo to <a href="https://venmo.com/Raye-Schiller" target="_blank" rel="noopener noreferrer">@Raye-Schiller</a>. November payouts are separate. If you’ve already sent your January stake, you’re all set.</p>'+ (staging?'<p><strong>Staging test.</strong> Skip the real payment and mark it received in the staging admin roster.</p>':'') +'<p>Once Raye confirms your payment and enrolls you, check your email for your login link.</p></div>';const success=signup.querySelector('.signup-success');document.activeElement?.blur();success.focus({preventScroll:true});success.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'center'});}
  catch(error){status.dataset.state='error';status.setAttribute('role','alert');status.textContent=error.message==='Failed to fetch'?'Connection interrupted. Please try again.':error.message;status.scrollIntoView({block:'nearest'});}
  finally{button.disabled=false;signup.removeAttribute('aria-busy');}
});
document.querySelector('#remove').addEventListener('submit',async event=>{
  event.preventDefault();const form=event.currentTarget,status=document.querySelector('#remove-status'),button=form.querySelector('button');button.disabled=true;
  try{const data=Object.fromEntries(new FormData(form));data.phone=normalizePhone(data.phone);if(!data.phone){status.textContent='Enter your 10-digit US phone number.';document.querySelector('#remove-phone').focus();return;}const response=await fetch('/api/remove',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});if(!response.ok)throw Error('Could not process your request. Please try again.');status.textContent='Any matching unused founding signup has been removed. Contact Raye for help removing an existing account.';form.reset();}catch(error){status.textContent=error.message;}finally{button.disabled=false;}
});
