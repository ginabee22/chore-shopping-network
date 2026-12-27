import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as csn from "../agent.mjs";

const now = Date.parse("2026-12-28T12:00:00Z");
const chore = (o = {}) => ({ id: 1, title: "Book the dentist", body: "", labels: [], created: "2026-12-20T12:00:00Z", closed: null, ...o });
const blank = () => ({ orders: {}, returns: {}, delivered: [], log: [], wakes: 0 });

test("reads the price from labels or text", () => {
  assert.equal(csn.minutes(chore({ labels: ["10m"] })), 10);
  assert.equal(csn.minutes(chore({ body: "about 1.5 hours" })), 90);
  assert.equal(csn.minutes(chore()), 25);
});
test("overdue beats old, and says why", () => {
  const late = csn.score(chore({ body: "due: 2026-12-25" }), blank(), now);
  assert.ok(late.score > csn.score(chore({ created: "2026-01-01T00:00:00Z" }), blank(), now).score);
  assert.match(late.why.join(), /overdue/);
});
test("two returns shrink the chore", () => {
  const s = blank(); s.returns[1] = [{}, {}];
  assert.deepEqual(csn.offer(chore({ labels: ["2h"] }), s), { full: 120, mins: 5, sample: true, payments: 1, each: 5 });
});
test("finds a connector in either listing shape", () => {
  const u = "http://sprite.internal/v1/gateway/github/conn_1";
  assert.equal(csn.findBase({ connected: [{ provider: "github", gateway_base_url: u + "/" }] }, "github"), u);
  assert.equal(csn.findBase({ github: { gateway_base_url: u } }, "github"), u);
  assert.equal(csn.findBase({ available: [{ provider: "github", setup_url: "x" }] }, "github"), null);
});

test("full order, return and delivery through a gateway", async (t) => {
  const issues = [{ number: 7, title: "Pay the bill", body: "", labels: [{ name: "10m" }], created_at: "2026-12-01T00:00:00Z", state: "open", html_url: "u" }, { number: 8, title: "a PR", pull_request: {}, state: "open", created_at: "2026-12-01T00:00:00Z" }];
  const posts = []; let auth = false, down = false;
  const gw = http.createServer((q, r) => {
    auth ||= !!q.headers.authorization;
    const base = `http://127.0.0.1:${gw.address().port}/github/c1`;
    if (down) { r.writeHead(503); return r.end("nope"); }
    if (q.url === "/list") return r.end(JSON.stringify({ connectors: [{ provider: "github", gateway_base_url: base }] }));
    if (q.method === "POST") { posts.push(q.url); q.resume(); return r.end("{}"); }
    r.end(JSON.stringify(issues));
  });
  await new Promise((d) => gw.listen(0, d));
  const port = 20000 + (process.pid % 20000);
  const app = spawn(process.execPath, ["server.mjs"], { cwd: new URL("..", import.meta.url), env: { ...process.env, PORT: port, CSN_REPO: "a/b", CSN_PIN: "secret-pin", CSN_STATE: (await mkdtemp(tmpdir() + "/csn-")) + "/s.json", GATEWAY_BASE: `http://127.0.0.1:${gw.address().port}`, NO_PROXY: "*" } });
  t.after(() => { app.kill(); gw.close(); });
  await new Promise((d) => app.stdout.once("data", d));
  const api = async (p, b, pin) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, b ? { method: "POST", body: JSON.stringify(b), headers: pin ? { "x-csn-pin": pin } : {} } : {}); return [r.status, await r.json()]; };

  let [, s] = await api("/api/show");
  assert.equal(s.mode, "live"); assert.deepEqual(s.lineup.map((c) => c.id), [7]);
  assert.equal((await api("/api/buy", { id: 7 }))[0], 401); assert.equal(posts.length, 0);
  assert.equal((await api("/api/buy", { id: 99 }, "secret-pin"))[0], 404);
  let r = await api("/api/buy", { id: 7 }, "secret-pin");
  assert.equal(r[0], 200); assert.equal(r[1].orders.length, 1); assert.equal(r[1].lineup.length, 0);
  assert.deepEqual(posts, ["/github/c1/repos/a/b/issues/7/comments"]);
  assert.equal((await api("/api/buy", { id: 7 }, "secret-pin"))[0], 409);
  assert.equal((await api("/api/return", { id: 7, reason: "toString" }, "secret-pin"))[0], 400);
  r = await api("/api/return", { id: 7, reason: "tired" }, "secret-pin");
  assert.equal(r[1].orders.length, 0); assert.equal(r[1].lineup.length, 1);
  down = true;
  assert.equal((await api("/api/buy", { id: 7 }, "secret-pin"))[0], 502);
  assert.equal((await api("/api/show"))[1].orders.length, 0);
  assert.equal(auth, false, "no credential is ever sent");
});
test("closing the issue completes the order", () => {
  const s = blank(); s.orders[1] = { mins: 10, at: "2026-12-27T00:00:00Z" };
  assert.equal(csn.settle([chore({ closed: "2026-12-28T00:00:00Z" })], s, now).length, 1);
  assert.deepEqual(s.orders, {}); assert.equal(s.delivered.length, 1);
});
test("props match whole words", () => {
  assert.equal(csn.prop("Book the dentist"), "🦷");
  assert.equal(csn.prop("Return the library book from 2024"), "📚");
  assert.equal(csn.prop("Fix the wobbly kitchen drawer"), "🔧");
  assert.equal(csn.prop("Education paperwork"), "📦");
});
