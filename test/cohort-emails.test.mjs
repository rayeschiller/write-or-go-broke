import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {emailContent} from '../public/admin/email-content.js';
import {JANUARY} from '../lib/cohorts.js';

test('previews escape edits and writer names and link only to the cohort', () => {
  const draft = {day:15, body:'hi <script>!\n\n[<img src=x>] and [you & me]', includeLeaders:true};
  const {html, text} = emailContent(draft, JANUARY, {leaders:['<b>Alex</b>', 'Jo & Sam']});
  assert.doesNotMatch(html, /<script>|<img|<b>Alex/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;b&gt;Alex&lt;\/b&gt; · Jo &amp; Sam/);
  assert.match(text, /you & me \(https:\/\/write\.rayeschiller\.com\/cohort\?cohort=january-2027\)/);
  assert.equal((html.match(/href="https:\/\/write\.rayeschiller\.com\/cohort\?cohort=january-2027"/g) || []).length, 3);
});

test('the January admin controls and scheduled mail work together in a simulated full round', () => {
  const result = spawnSync(process.execPath, ['--experimental-test-module-mocks',
    new URL('./cohort-emails-runner.mjs', import.meta.url).pathname], {encoding:'utf8', timeout:20000});
  assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
});
