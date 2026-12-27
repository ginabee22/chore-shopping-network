import http from "node:http";
import { readFile } from "node:fs/promises";
import { timingSafeEqual, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import * as csn from "./agent.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const PORT = +(process.env.PORT || 8080);
const REPO = process.env.CSN_REPO || "";
const PIN = process.env.CSN_PIN || "";
const FILE = process.env.CSN_STATE || here("./state.json");
const FRESH = 5 * 60000;
const REASONS = { big: "It is bigger than it looked on TV", tired: "Wrong day, no energy", waiting: "Waiting on somebody else", scary: "I am a little bit afraid of it" };

if (REPO && !/^[\w.-]+\/[\w.-]+$/.test(REPO)) throw new Error("CSN_REPO must look like owner/name");

const state = await csn.loadState(FILE);
let cache = { at: 0, chores: [], mode: "off", error: null, patter: {} };
let running = null;

async function sample() {
  const now = Date.now();
  return JSON.parse(await readFile(here("./sample-chores.json"), "utf8")).map((c) => ({
    ...c, created: new Date(now - c.days * 86400000).toISOString(), closed: null, url: null,
    body: c.dueIn == null ? "" : `due: ${new Date(now + c.dueIn * 86400000).toISOString().slice(0, 10)}`,
  }));
}

async function wake(reason) {
  running ??= (async () => {
    try {
      if (!REPO) {
        cache = { ...cache, at: Date.now(), chores: await sample(), mode: "sample", error: null };
        return;
      }
      const gh = await csn.connect("github");
      if (!gh) throw new Error("No GitHub connector is available to this Sprite");
      const chores = await csn.fetchChores(gh, REPO);
      csn.settle(chores, state);
      state.wakes++;
      state.lastWake = new Date().toISOString();
      const patter = {};
      const ai = await csn.connect("openrouter").catch(() => null);
      if (ai) {
        await Promise.all(csn.lineup(chores, state).slice(0, 3).map(async (c) => {
          patter[c.id] = await csn.aiPitch(ai, c, c.offer, c.why).catch(() => undefined);
        }));
      }
      const top = csn.lineup(chores, state)[0];
      csn.note(state, `${reason}: ${chores.filter((c) => !c.closed).length} open chores. ${top ? `Tonight's headliner is "${top.title}".` : "Shelves are empty!"}`);
      await csn.saveState(FILE, state);
      cache = { at: Date.now(), chores, mode: "live", error: null, patter };
    } catch (e) {
      console.error("wake failed:", e.message);
      // Keep the last good lineup, and say so on air.
      cache = { ...cache, at: Date.now(), error: "The agent could not reach GitHub just now." , mode: cache.chores.length ? cache.mode : "down" };
    }
  })().finally(() => { running = null; });
  return running;
}

const show = () => ({
  mode: cache.mode, error: cache.error, repo: cache.mode === "live" ? REPO : null, checked: cache.at ? new Date(cache.at).toISOString() : null,
  wakes: state.wakes, reasons: REASONS,
  lineup: csn.lineup(cache.chores, state).slice(0, 12).map((c) => ({ ...c, pitch: { ...c.pitch, ...(cache.patter[c.id] || {}) } })),
  orders: Object.entries(state.orders).map(([id, o]) => ({ id: +id, ...o })),
  delivered: state.delivered.slice(-8).reverse(), log: state.log.slice(-12).reverse(),
});

const hash = (s) => createHash("sha256").update(String(s)).digest();
const isOwner = (req) => PIN.length >= 6 && timingSafeEqual(hash(req.headers["x-csn-pin"] || ""), hash(PIN));
let misses = [];
function guard(req) {
  misses = misses.filter((t) => Date.now() - t < 60000);
  if (misses.length >= 10) return [429, "Too many wrong PINs. Try again in a minute."];
  if (!isOwner(req)) { misses.push(Date.now()); return [401, "That is not the owner's PIN."]; }
  if (cache.mode !== "live") return [409, "Not connected to GitHub, so there is nothing to order for real."];
}

async function body(req) {
  let s = "";
  for await (const part of req) { s += part; if (s.length > 4000) throw new Error("too long"); }
  return JSON.parse(s || "{}");
}

async function act(req, res, kind) {
  const no = guard(req);
  if (no) return send(res, no[0], { error: no[1] });
  let input;
  try { input = await body(req); } catch { return send(res, 400, { error: "That order form is unreadable." }); }
  const c = cache.chores.find((x) => x.id === input.id && !x.closed);
  if (!c) return send(res, 404, { error: "That item is no longer on the shelf." });
  const gh = await csn.connect("github").catch(() => null);
  if (!gh) return send(res, 502, { error: "The GitHub connector did not answer." });
  if (kind === "buy") {
    if (state.orders[c.id]) return send(res, 409, { error: "You already ordered this one." });
    const o = csn.offer(c, state);
    await csn.comment(gh, REPO, c.id, `📺 **Sold!** You ordered ${o.sample ? "the travel size of " : ""}this chore from the Chore Shopping Network.\n\nPrice: ${o.payments} easy payment${o.payments > 1 ? "s" : ""} of ${o.each} minutes. Close this issue to accept delivery.`);
    state.orders[c.id] = { title: c.title, at: new Date().toISOString(), mins: o.mins, sample: o.sample };
    csn.note(state, `Sold "${c.title}" for ${o.mins} minutes.`);
  } else {
    const reason = Object.hasOwn(REASONS, input.reason) ? input.reason : null;
    if (!reason) return send(res, 400, { error: "Pick a reason for the return." });
    await csn.comment(gh, REPO, c.id, `📦 **Returned to the Chore Shopping Network.** Reason: ${REASONS[reason]}.`);
    delete state.orders[c.id];
    (state.returns[c.id] ??= []).push({ at: new Date().toISOString(), reason });
    const small = state.returns[c.id].length === 2;
    csn.note(state, `"${c.title}" came back: ${REASONS[reason].toLowerCase()}.${small ? " From now on I only sell it in travel size." : ""}`);
  }
  delete cache.patter[c.id];
  await csn.saveState(FILE, state);
  send(res, 200, show());
}

function send(res, code, data, type = "application/json; charset=utf-8") {
  res.writeHead(code, {
    "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(typeof data === "string" || Buffer.isBuffer(data) ? data : JSON.stringify(data));
}

const FILES = { "/": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"], "/style.css": ["style.css", "text/css"] };

http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://x").pathname;
    if (req.method === "GET" && FILES[path]) return send(res, 200, await readFile(here("./public/" + FILES[path][0])), FILES[path][1] + "; charset=utf-8");
    if (req.method === "GET" && path === "/api/show") {
      if (Date.now() - cache.at > FRESH) await wake("Somebody turned the TV on");
      return send(res, 200, show());
    }
    // The daily automation calls this. Public callers cannot make it run more than once a minute.
    if (req.method === "POST" && path === "/api/wake") {
      if (Date.now() - cache.at > 60000) await wake("Scheduled wake");
      return send(res, 200, { ok: !cache.error, checked: cache.at });
    }
    if (req.method === "POST" && path === "/api/login") {
      const no = guard(req);
      return no ? send(res, no[0], { error: no[1] }) : send(res, 200, { ok: true });
    }
    if (req.method === "POST" && path === "/api/buy") return await act(req, res, "buy");
    if (req.method === "POST" && path === "/api/return") return await act(req, res, "return");
    send(res, 404, { error: "Dead air." });
  } catch (e) {
    console.error(e.message);
    if (!res.headersSent) send(res, 502, { error: "Technical difficulties. Nothing was changed on our side, please try again." });
  }
}).listen(PORT, () => console.log(`CSN on air at :${PORT}, ${REPO ? "selling " + REPO : "sample chores"}`));
