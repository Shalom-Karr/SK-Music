// Fails when yesterday's Worker requests come near the free plan's daily limit (100,000) or jump.
// The Actions log is public, so it never prints a count.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const LINE = 60_000;
export const JUMP = 1.5;

const day = (now, back) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - back)).toISOString().slice(0, 10);

export function problems(rows, now) {
  const [yesterday, before] = [day(now, 1), day(now, 2)].map((d) => {
    const r = rows.filter((x) => x.dimensions.datetimeHour.startsWith(d));
    return { hours: new Set(r.map((x) => x.dimensions.datetimeHour)).size, requests: r.reduce((n, x) => n + x.sum.requests, 0), errors: r.reduce((n, x) => n + x.sum.errors, 0) };
  });
  const out = [];
  if (yesterday.hours < 24) out.push(`only ${yesterday.hours} of 24 hours have data`);
  if (yesterday.requests >= LINE) out.push("requests are at or above the warning line");
  if (before.hours === 24 && yesterday.requests >= before.requests * JUMP) out.push("requests jumped by half or more in a day");
  if (yesterday.errors > yesterday.requests * 0.01) out.push("more than 1 percent of requests failed");
  return out;
}

export async function readRows(accountTag, token, now, fetcher = fetch) {
  const query = `query($a:String!,$s:Time!,$e:Time!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:1000,filter:{scriptName:"skmusic",datetime_geq:$s,datetime_lt:$e}){sum{requests errors} dimensions{datetimeHour}}}}}`;
  const res = await fetcher("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { a: accountTag, s: `${day(now, 2)}T00:00:00Z`, e: `${day(now, 0)}T00:00:00Z` } }),
  });
  const body = await res.json().catch(() => ({}));
  const account = body.data?.viewer?.accounts?.[0];
  if (!res.ok || body.errors?.length || !account) throw new Error(`Cloudflare did not give the traffic (HTTP ${res.status}). The key may lack "Account Analytics: Read".`);
  return account.workersInvocationsAdaptive;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const accountTag = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").match(/"account_id":\s*"([0-9a-f]{32})"/)[1];
  try {
    const found = problems(await readRows(accountTag, process.env.TRAFFIC_TOKEN, new Date()), new Date());
    for (const p of found) console.log(`::error::SK Music traffic yesterday: ${p}. See the Worker's metrics in Cloudflare.`);
    if (!found.length) console.log("Traffic yesterday is within limits.");
    process.exitCode = found.length ? 1 : 0;
  } catch (e) {
    console.log(`::error::Traffic check did not run: ${e.message}`);
    process.exitCode = 2;
  }
}
