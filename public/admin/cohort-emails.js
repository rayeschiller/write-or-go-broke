import {emailContent} from './email-content.js';

const $ = id => document.getElementById(id);
const formatDate = new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', timeZone:'UTC'});
const when = email => formatDate.format(new Date(email.date)) + (email.day === 30 ? ' · 7 pm' : ' · 9 am');
const quantity = (count, label) => count + ' ' + label + (count === 1 ? '' : 's');

function delivery(email) {
  const {sent, failed, pending} = email.stats;
  const counts = [];
  if (sent) counts.push(sent + ' sent');
  if (failed) counts.push(failed + ' failed');
  if (pending) counts.push(pending + ' unconfirmed');
  if (!email.enabled && !email.past) counts.push('Paused');
  return counts.join(' · ') || (email.past ? 'No sends' : 'Scheduled');
}

export function emailPanel(api, cohort) {
  const form = $('email-form');
  const subject = $('email-subject'), body = $('email-body');
  const enabled = $('email-enabled'), leaders = $('email-leaders'), completed = $('email-completed');
  let model, selected, busy = false;
  const edit = () => ({
    day:selected.day, subject:subject.value, body:body.value, enabled:enabled.checked, includeLeaders:leaders.checked
  });
  const dirty = () => selected && Object.entries(edit()).some(([key, value]) => selected[key] !== value);
  const canRefresh = () => !busy && (!dirty() || window.confirm('Discard your unsaved email changes?'));

  function feedback(text = '', error = false) {
    $('email-feedback').className = text ? (error ? 'status-error' : 'status-ok') : '';
    $('email-feedback').textContent = text;
  }

  function schedule() {
    const buttons = model.emails.map(email => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(email === selected));
      for (const [tag, text] of [['span', 'Day ' + email.day], ['strong', email.title], ['small', when(email)], ['small', delivery(email)]]) {
        const element = document.createElement(tag);
        element.textContent = text;
        button.append(element);
      }
      button.addEventListener('click', () => {
        if (selected === email || !canRefresh()) return;
        select(email);
        if (window.matchMedia('(max-width: 760px)').matches) form.scrollIntoView({block:'start'});
      });
      return button;
    });
    $('email-schedule').replaceChildren(...buttons);
  }

  function controls() {
    const locked = busy || selected.past;
    $('email-delivery').textContent = when(selected) + ' PT · ' + (dirty() ? 'Unsaved changes' : delivery(selected)) +
      (selected.stats.sent ? ' · Sent means accepted by the email provider.' : '');
    for (const control of [enabled, subject, body, leaders]) control.disabled = locked;
    $('email-save').disabled = locked || !dirty();
    $('email-test').disabled = busy || !model.canTest;
    $('email-completed-option').hidden = selected.day !== 30 || !$('email-editor').hidden;
    $('email-sample').hidden = !leaders.checked;
    $('email-preview').hidden = !$('email-editor').hidden;
    if ($('email-preview').hidden) return;
    $('preview-subject').textContent = subject.value;
    $('preview-message').innerHTML = emailContent(edit(), cohort, {
      checkedIn:completed.checked, leaders:['Sam','Jo','Taylor'], test:true
    }).html;
  }

  function showEditor(open) {
    $('email-editor').hidden = !open;
    $('show-editor').setAttribute('aria-pressed', String(open));
    $('show-preview').setAttribute('aria-pressed', String(!open));
    controls();
  }

  function select(email) {
    selected = email;
    subject.value = email.subject;
    body.value = email.body;
    enabled.checked = email.enabled;
    leaders.checked = email.includeLeaders;
    completed.checked = false;
    $('email-leaders-option').hidden = ![15,30].includes(email.day);
    $('email-heading').textContent = 'Day ' + email.day + ' · ' + email.title;
    $('email-hint').textContent = 'Text in [brackets] links to the ' +
      ([15,23].includes(email.day) ? 'leaderboard.' : 'check-in page.') +
      (email.day === 30 ? ' The linked line is hidden for writers who already checked in.' : '');
    feedback();
    schedule();
    showEditor(false);
  }

  function load(data) {
    model = data;
    const {eligible, eveningOnly, awaitingEnrollment} = model.counts;
    $('email-audience').textContent = quantity(eligible, 'eligible writer') + ' right now';
    $('email-timing').textContent = (eligible - eveningOnly) + ' at 9 am · ' + eveningOnly +
      ' at 7 pm only. Day 30 goes to everyone eligible at 7 pm.';
    $('email-enroll').hidden = !awaitingEnrollment;
    $('email-enroll').textContent = quantity(awaitingEnrollment, 'paid writer') + ' awaiting enrollment ↗';
    $('email-warning').hidden = model.configured;
    $('email-warning').textContent = 'Automatic sending is unavailable here. You can still edit and preview the emails.';
    $('email-from').textContent = 'From and replies · ' + model.sender;
    $('email-test-note').textContent = model.canTest ? 'Test goes only to ' + model.testRecipient + ' and includes unsaved edits.' :
      'Test delivery is off in this environment.';
    select(model.emails.find(e => e.day === selected?.day) || model.emails.find(e => !e.past && e.enabled) || model.emails[0]);
    $('email-panel').hidden = false;
  }

  async function submit(action) {
    if (!selected || busy || (action === 'save' && (selected.past || !dirty()))) return;
    if (!subject.value.trim() || !body.value.trim()) {
      showEditor(true);
      feedback('Enter a subject and a message.', true);
      (subject.value.trim() ? body : subject).focus();
      return;
    }
    const data = {...edit(), action, expectedVersion:selected.version, checkedIn:completed.checked};
    busy = true;
    controls();
    feedback(action === 'test' ? 'Sending test…' : 'Saving…');
    try {
      const result = await api('/api/admin-cohort-emails', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
      });
      if (action === 'test') {
        feedback('Test sent to ' + result.to + '.');
      } else {
        Object.assign(selected, result.email);
        select(selected);
        feedback(selected.enabled ? 'Saved. Automatic sending is on.' : 'Saved. This check-in email is paused. Regular reminders continue.');
      }
    } catch (error) {
      feedback(error.message, true);
    } finally {
      busy = false;
      if (selected) controls();
    }
  }

  form.noValidate = true;
  form.addEventListener('input', () => { feedback(); controls(); });
  form.addEventListener('submit', event => { event.preventDefault(); submit('save'); });
  $('email-test').addEventListener('click', () => submit('test'));
  $('show-editor').addEventListener('click', () => showEditor(true));
  $('show-preview').addEventListener('click', () => showEditor(false));
  window.addEventListener('beforeunload', event => {
    if (dirty()) { event.preventDefault(); event.returnValue = true; }
  });
  return {load, canRefresh, reset() {
    model = selected = null;
    form.reset();
    $('email-panel').hidden = true;
    $('email-schedule').replaceChildren();
    $('preview-message').replaceChildren();
    $('preview-subject').textContent = '';
  }};
}
