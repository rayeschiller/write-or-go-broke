import {FOUNDING} from './cohorts.js';
export function reminderEmail({test=false,slot='evening',cohort=FOUNDING,free=false}={}){
 const query=cohort===FOUNDING?'':'?cohort='+encodeURIComponent(cohort);
 const dashboardUrl='https://write.rayeschiller.com/cohort'+query;
 const challengeUrl=free?dashboardUrl:'https://write.rayeschiller.com/challenge'+query;
 const reason=free?'to add a day to the leaderboard. It’s free through December 31.':'to keep today’s $5.';
 const subject=(test?(slot==='morning'?'[Test · 9 am] ':'[Test] '):'')+'hey bb did you write yet?';
 const text='WRITE OR GO BROKE\n\nhey bb did you write yet?\n\nAT LEAST 10 MIN BB.\n\nA new joke. An old joke. One you’re still figuring out. It all counts.\n\nYou haven’t checked in today. Give it ten minutes, then check in before midnight Pacific '+reason+'\n\nI wrote today → '+challengeUrl+'\n\nAlready wrote? Just pop in and check in.\n\n'+(test?'This is a test of your daily '+(slot==='morning'?'9 am':'evening')+' reminder, sent only to you.\n\n':'')+'Don’t want reminder emails? Turn them off anytime in your challenge dashboard.'+(free?'\n'+dashboardUrl:'');
 const html=`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;background-color:#fff9f2;color:#203e8a;font-family:'DM Sans',Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#fff9f2" style="background-image:linear-gradient(rgba(64,100,172,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(64,100,172,.07) 1px,transparent 1px);background-size:22px 22px">
    <tr><td align="center" style="padding:32px 16px">
      <!--[if mso]><table role="presentation" width="540" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;text-align:left">
        <tr><td bgcolor="#f0b9c6" style="padding:0 5px 6px 0">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#fffdfa" style="border:1px solid #203e8a;color:#203e8a;font-family:'DM Sans',Arial,Helvetica,sans-serif">
            <tr><td style="padding:20px 24px;border-bottom:1px solid #b5bfd7;font-size:23px;line-height:1.1;font-weight:bold;letter-spacing:-1px">
              WRITE OR<br><span style="display:inline-block;margin-top:4px;padding:2px 4px;background-color:#f0b9c6;font:normal 21px/1.2 'Special Elite','Courier New',monospace">GO BROKE *</span>
            </td></tr>
            <tr><td style="padding:28px 24px">
              <h1 style="margin:0 0 14px;font-size:34px;line-height:1.25;letter-spacing:-1px">hey bb did you <span style="display:inline-block;padding:0 5px;background-color:#f0b9c6;font-family:'Special Elite','Courier New',monospace;font-weight:normal">write yet?</span></h1>
              <p style="margin:0 0 24px;font:13px/1.5 'DM Mono','Courier New',monospace">AT LEAST 10 MIN BB.</p>
              <p style="margin:0 0 16px;font-size:16px;line-height:1.6">A new joke. An old joke. One you’re still figuring out. It all counts.</p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6">You haven’t checked in today. Give it ten minutes, then check in before <strong>midnight Pacific</strong> ${reason}</p>
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr><td bgcolor="#284eae" style="border:1px solid #203e8a;border-radius:3px;box-shadow:2px 3px 0 #203e8a;mso-padding-alt:14px 20px">
                  <a href="${challengeUrl}" style="display:inline-block;padding:14px 20px;color:#fffdfa;font:bold 14px/1.4 'DM Mono','Courier New',monospace;text-decoration:none;mso-padding-alt:0">I wrote today ✓</a>
                </td></tr>
              </table>
              <p style="margin:22px 0 0;color:#596783;font-size:13px;line-height:1.6">Already wrote? Just pop in and check in.</p>
              ${test?'<p style="font-size:12px;color:#596783;margin:20px 0 0">This is a daily reminder preview, sent only to you.</p>':''}
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:18px 24px;font:12px/1.6 'DM Sans',Arial,Helvetica,sans-serif;color:#596783">
          Don’t want reminder emails? Turn them off anytime in your <a href="${dashboardUrl}" style="color:#203e8a;text-decoration:underline">challenge dashboard</a>.
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;
 return {subject,text,html};
}
