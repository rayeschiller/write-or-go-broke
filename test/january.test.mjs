import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {FOUNDING, NOVEMBER, JANUARY, JANUARY_SCHEDULE, paymentMatches} from '../lib/cohorts.js';
import {challengeState} from '../lib/challenge.js';
import {nextRegistrationOpen} from '../lib/next-cohort.js';

test('extensions open after November ends and close at midnight Pacific on Jan 1', () => {
  assert.equal(nextRegistrationOpen(new Date('2026-12-22T07:59:59Z')), false);
  assert.equal(nextRegistrationOpen(new Date('2026-12-22T08:00:00Z')), true);
  assert.equal(nextRegistrationOpen(new Date('2027-01-01T07:59:59Z')), true);
  assert.equal(nextRegistrationOpen(new Date('2027-01-01T08:00:00Z')), false);
  const state = time => challengeState(JANUARY_SCHEDULE,new Date(time));
  assert.equal(state('2027-01-01T08:00:00Z').day, 1);
  assert.equal(state('2027-01-31T07:59:59Z').day, 30);
  assert.equal(state('2027-01-31T08:00:00Z').phase, 'ended');
});

test('only original founding payments can omit the signup timestamp, and enrollment must not predate signup',()=>{
  const signup={createdAt:'2026-10-12T10:00:00Z'};
  const legacy={paid:true,enrolled:true,enrolledAt:'2026-10-18T10:00:00Z'};
  assert.ok(paymentMatches(signup,legacy,FOUNDING));
  assert.equal(paymentMatches({...signup,createdAt:'2026-11-02T00:00:00Z'},legacy,FOUNDING),false);
  for(const round of [NOVEMBER,JANUARY]){
    assert.equal(paymentMatches(signup,legacy,round),false);
    assert.ok(paymentMatches(signup,{...legacy,signupCreatedAt:signup.createdAt},round));
  }
});

function runFixture(script) {
  const result=spawnSync(process.execPath,['--experimental-test-module-mocks',new URL(script,import.meta.url).pathname],{encoding:'utf8',timeout:20000});
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
}

test('January requests, enrollment and November Venmo payouts are independent for both kinds of returning login', () => {
  runFixture('./january-runner.mjs');
});

test('legacy founding logins can renew after skipping November or requesting it without enrolling',()=>{
  runFixture('./founder-renewals-runner.mjs');
});

test('free writing days use the November roster and leave payouts and January enrollment alone',()=>{
  runFixture('./free-extension-runner.mjs');
});
