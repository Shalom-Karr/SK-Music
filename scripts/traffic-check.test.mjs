import assert from "node:assert/strict";
import { test } from "node:test";
import { problems, readRows } from "./traffic-check.mjs";

const NOW = new Date("2026-12-25T01:20:00Z");
const rows = (date, total, { hours = 24, errors = 0 } = {}) =>
  Array.from({ length: hours }, (_, h) => ({ dimensions: { datetimeHour: `${date}T${String(h).padStart(2, "0")}:00:00Z` }, sum: { requests: total / hours, errors: errors / hours } }));

test("a normal day is quiet", () => assert.deepEqual(problems([...rows("2026-12-23", 39_600), ...rows("2026-12-24", 40_800)], NOW), []));
test("the warning line itself counts", () => assert.equal(problems([...rows("2026-12-23", 57_600), ...rows("2026-12-24", 60_000)], NOW).length, 1));
test("a jump of half counts below the line", () => assert.match(problems([...rows("2026-12-23", 24_000), ...rows("2026-12-24", 36_000)], NOW)[0], /jumped/));
test("no jump is claimed when the day before is incomplete", () => assert.deepEqual(problems([...rows("2026-12-23", 2_400, { hours: 12 }), ...rows("2026-12-24", 40_800)], NOW), []));
test("missing hours are not a quiet day", () => assert.match(problems(rows("2026-12-23", 39_600), NOW)[0], /0 of 24/));
test("errors above 1 percent count", () => assert.match(problems([...rows("2026-12-23", 24_000), ...rows("2026-12-24", 24_000, { errors: 480 })], NOW)[0], /failed/));
test("today's hours are ignored", () => assert.deepEqual(problems([...rows("2026-12-23", 39_600), ...rows("2026-12-24", 40_800), ...rows("2026-12-25", 99_000, { hours: 1 })], NOW), []));
test("a refused key is an error, never a quiet day", async () => {
  const refuse = async () => ({ ok: true, status: 200, json: async () => ({ data: null, errors: [{ message: "not authorized" }] }) });
  await assert.rejects(readRows("a", "t", NOW, refuse), /Account Analytics/);
});
test("exactly the two days before today are asked for", async () => {
  let vars;
  await readRows("a", "t", NOW, async (_u, o) => { vars = JSON.parse(o.body).variables; return { ok: true, status: 200, json: async () => ({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: [] }] } } }) }; });
  assert.deepEqual(vars, { a: "a", s: "2026-12-23T00:00:00Z", e: "2026-12-25T00:00:00Z" });
});
