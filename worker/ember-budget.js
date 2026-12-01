const RESERVATION = 320_000;
const PLANNED_BUDGET = 8_000_000;
const CREDIT_LIMIT = 10_000_000;
const DEMO_RESERVATION = 20_800;
const DEMO_BUDGET = 250_000;
const TIME_ZONE = 'America/Los_Angeles';
const localDate = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});
const readableDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 6,
});
const money = amount => dollars.format(amount / 1_000_000);

function pacificDay(now) {
  const parts = Object.fromEntries(localDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export async function reserveSpend(env, key, { publicDemo = false } = {}) {
  const amount = publicDemo ? DEMO_RESERVATION : RESERVATION;
  const demoLimit = publicDemo
    ? "AND (SELECT COALESCE(SUM(microdollars), 0) FROM ember_spend WHERE review_id LIKE 'public-demo:%') + ? <= ?"
    : '';
  const budgets = publicDemo ? [amount, PLANNED_BUDGET, amount, DEMO_BUDGET] : [amount, PLANNED_BUDGET];
  return env.DB.prepare(
    `INSERT INTO ember_spend (review_id, microdollars, usage_day)
     SELECT ?, ?, ? WHERE (SELECT COALESCE(SUM(microdollars), 0) FROM ember_spend) + ? <= ?
     ${demoLimit} RETURNING review_id`,
  ).bind(key, amount, pacificDay(new Date()), ...budgets).first();
}

export async function recordSpend(env, key, trace) {
  if (trace.estimated_cost_microdollars !== null) {
    await env.DB.prepare('UPDATE ember_spend SET microdollars=?, confirmed=1 WHERE review_id=?')
      .bind(trace.estimated_cost_microdollars, key).run();
  }
}

export async function emberCredits(env, now = new Date()) {
  const day = pacificDay(now);
  const firstDay = new Date(Date.parse(day) - 6 * 86_400_000).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT usage_day AS day, SUM(microdollars) AS microdollars, COUNT(*) AS request_count
     FROM ember_spend WHERE confirmed=1 GROUP BY usage_day ORDER BY usage_day DESC`,
  ).all();
  const spent = results.reduce((total, row) => total + row.microdollars, 0);
  const today = results.find(row => row.day === day);
  return {
    day, time_zone: TIME_ZONE, limit_microdollars: CREDIT_LIMIT,
    today_microdollars: today?.microdollars ?? 0, today_requests: today?.request_count ?? 0,
    spent_microdollars: spent, remaining_microdollars: Math.max(0, CREDIT_LIMIT - spent),
    has_undated_usage: results.some(row => row.day === null),
    daily: results.filter(row => row.day >= firstDay && row.day <= day),
  };
}

export function emberAdmin(usage, headers) {
  const history = usage.daily.filter(row => row.day !== usage.day);
  const recent = history.length ? `
    <section class="recent" aria-labelledby="recent-title">
      <h2 id="recent-title">Recent daily spend</h2>
      <dl>${history.map(row => `<div><dt>${readableDate.format(new Date(row.day))}</dt><dd>${money(row.microdollars)}</dd></div>`).join('')}</dl>
    </section>` : '';
  const bar = Math.min(100, 100 * usage.spent_microdollars / usage.limit_microdollars);
  return new Response(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="60">
<title>MakeRoom Admin</title>
<style>
  :root{color-scheme:light dark;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
    --text:light-dark(#20241f,#e8ede5);--muted:light-dark(#525e52,#acb9ad);
    --page:light-dark(#f5f7f1,#171b18);--panel:light-dark(#fff,#202721);
    --rule:light-dark(#dce4d7,#39453a);--accent:light-dark(#286842,#8fcea1)}
  *{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--text)}
  header{border-bottom:1px solid var(--rule)}
  .bar,main{max-width:940px;margin:0 auto;padding:18px clamp(18px,5vw,52px)}
  .bar{display:flex;align-items:center;justify-content:space-between;gap:16px}
  .brand{font-weight:700;letter-spacing:-.025em}
  .brand small{font-weight:500;color:var(--muted);padding-left:8px}
  a{color:var(--accent);font-size:.9rem;text-underline-offset:4px}
  main{padding-top:clamp(28px,7vw,64px)}
  h1{font-size:clamp(2rem,6vw,3.4rem);line-height:1.05;letter-spacing:-.06em;margin:0 0 18px}
  h2{margin:0 0 8px;font-size:1rem;font-weight:650}
  .credits{background:var(--panel);border:1px solid var(--rule);border-radius:20px;
    padding:clamp(18px,5vw,32px);display:grid;gap:22px}
  .stats{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:0}
  dt,.note{color:var(--muted);font-size:.92rem}dd{margin:0;font-variant-numeric:tabular-nums}
  .stats dd{font-size:clamp(1.6rem,5vw,2.7rem);font-weight:650;letter-spacing:-.045em;line-height:1.2;margin-top:6px}
  .track{background:var(--rule);height:8px;border-radius:999px;overflow:hidden}
  .fill{background:var(--accent);width:${bar}%;height:100%}
  .note{margin:0}.recent{padding:24px 0}.recent dl{margin:0}.recent div{display:flex;justify-content:space-between;
    border-bottom:1px solid var(--rule);padding:8px 0}
  @media(max-width:410px){.stats{grid-template-columns:1fr}}
</style>
<header><div class="bar"><span class="brand">MakeRoom <small>Admin</small></span><a href="/admin">Refresh usage</a></div></header>
<main>
  <h1>Ember credits</h1>
  <section class="credits" aria-label="MakeRoom Ember spending">
    <dl class="stats">
      <div><dt>Tracked today · ${readableDate.format(new Date(usage.day))} Pacific</dt><dd>${money(usage.today_microdollars)}</dd><p class="note">${usage.today_requests} confirmed Ember ${usage.today_requests === 1 ? 'call' : 'calls'}</p></div>
      <div><dt>Remaining of ${money(usage.limit_microdollars)}</dt><dd>${money(usage.remaining_microdollars)}</dd></div>
    </dl>
    <div class="track" role="progressbar" aria-label="Ember budget used" aria-valuenow="${bar}" aria-valuemin="0" aria-valuemax="100"><div class="fill"></div></div>
    <p class="note">Estimated from MakeRoom’s Ember responses. ${money(usage.spent_microdollars)} used so far.${usage.has_undated_usage ? ' Earlier requests contribute to the total only.' : ''}</p>
  </section>
  ${recent}
</main>
</html>`, { headers: {
    ...headers, 'Content-Type': 'text/html; charset=UTF-8', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  } });
}
