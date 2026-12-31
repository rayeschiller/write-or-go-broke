// The admin preview and the email provider use the same markup. Edits are plain
// text. Only the two fixed cohort links can be created with square brackets.
const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));

export function emailContent(email, cohort, {checkedIn = false, leaders = [], test = false} = {}) {
  const query = '?cohort=' + encodeURIComponent(cohort);
  const dashboard = 'https://write.rayeschiller.com/cohort' + query;
  const link = [15, 23].includes(email.day) ? dashboard : 'https://write.rayeschiller.com/challenge' + query;
  const linkPattern = /\[([^\[\]\n]+)\]/g;
  const anchor = (url, label) => `<a href="${url}" target="_blank" rel="noopener" style="color:#284eae;font-weight:bold;text-decoration:underline">${label}</a>`;
  const blocks = [], plain = [];
  for (const paragraph of email.body.trim().split(/\n\s*\n/)) {
    const lines = paragraph.split('\n');
    const bullets = lines.every(line => line.startsWith('- '));
    const htmlLines = [], textLines = [];
    for (const line of lines) {
      const nudge = email.day === 30 && /\[[^\[\]]+\]/.test(line);
      if (nudge && checkedIn) continue;
      const html = escape(bullets ? line.slice(2) : line).replace(linkPattern, (_, label) => anchor(link, label));
      htmlLines.push(bullets ? '<li>' + html + '</li>' : nudge ? '<strong>' + html + '</strong>' : html);
      textLines.push(line.replace(linkPattern, (_, label) => label + ' (' + link + ')'));
    }
    if (!htmlLines.length) continue;
    blocks.push(bullets ? '<ul style="padding-left:22px;margin:0 0 16px">' + htmlLines.join('') + '</ul>' :
      '<p style="margin:0 0 16px">' + htmlLines.join('<br>') + '</p>');
    plain.push(textLines.join('\n'));
  }
  if (email.includeLeaders && leaders.length) {
    const title = (test ? 'Sample · ' : '') + 'Leading right now';
    blocks.push(`<div style="background:#fbe8eb;padding:12px 16px"><strong>${title}</strong><br>${leaders.map(escape).join(' · ')}</div>`);
    plain.push(title + '\n' + leaders.join(' · '));
  }
  const html = `<div style="max-width:540px;margin:auto;text-align:left;color:#203e8a;background:#fffdfa;border:1px solid #203e8a;box-shadow:5px 6px 0 #f0b9c6;font:16px/1.6 'DM Sans',Arial,sans-serif;overflow-wrap:anywhere">
    <div style="padding:18px 22px;border-bottom:1px solid #b5bfd7;font:bold 19px/1.15 Arial,sans-serif;letter-spacing:-1px">WRITE OR<br><span style="background:#f0b9c6;font:normal 19px/1.4 'Special Elite','Courier New',monospace;padding:2px 4px">GO BROKE *</span></div>
    <div style="padding:24px 22px 10px">${blocks.join('')}</div>
    <div style="color:#596783;font-size:12px;padding:8px 22px 20px">Manage email reminders in your ${anchor(dashboard, 'challenge dashboard')}.</div>
  </div>`;
  plain.push('Manage email reminders in your challenge dashboard.\n' + dashboard);
  return {html, text: plain.join('\n\n')};
}
