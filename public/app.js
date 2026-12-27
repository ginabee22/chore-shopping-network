const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const SLOT = 45;
let show = null, current = null, left = SLOT, typing = 0, pin = sessionStorage.getItem("csn-pin") || "", owner = false, busy = false;
// Visitors can play along. Their orders live in this tab and never reach GitHub.
const guest = { orders: new Map(), returns: new Map() };

for (let i = 0; i < 16; i++) $("bulbs").append(el("i"));

/* ---------- sound, only after the viewer asks ---------- */
let audio = null;
function tones(seq, type = "square") {
  if (!audio) return;
  let t = audio.currentTime + 0.02;
  for (const [f, d] of seq) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0005, t + d * 1.6);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + d * 1.7); t += d;
  }
}
const jingle = () => tones([[523, .12], [659, .12], [784, .12], [1047, .24], [784, .12], [1047, .4]], "triangle");
const chaching = () => tones([[1319, .07], [1760, .07], [2093, .4]]);
const womp = () => tones([[311, .25], [294, .25], [277, .25], [262, .6]], "sawtooth");
function speak(text) {
  if (!audio || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US"; u.rate = 1.08; u.pitch = 0.85; speechSynthesis.speak(u);
}
$("sound").onclick = () => {
  if (audio) { audio.close(); audio = null; window.speechSynthesis?.cancel(); }
  else { audio = new AudioContext(); jingle(); if (current) speak(current.pitch.line); }
  $("sound").textContent = audio ? "Turn sound off" : "Turn sound on";
  $("sound").setAttribute("aria-pressed", String(!!audio));
};

/* ---------- broadcast ---------- */
function say(text) {
  clearInterval(typing);
  const p = $("line");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { p.textContent = text; return; }
  let i = 0; $("host").classList.add("talk");
  typing = setInterval(() => {
    i += 2; p.textContent = text.slice(0, i);
    if (i >= text.length) { clearInterval(typing); $("host").classList.remove("talk"); }
  }, 32);
}
const replay = (node, cls) => { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); };
function shelf() {
  return (show?.lineup || []).filter((c) => !guest.orders.has(c.id)).map((c) => {
    if ((guest.returns.get(c.id) || 0) < 2 || c.offer.sample) return c;
    const mins = Math.min(5, c.offer.full);
    return { ...c, offer: { ...c.offer, mins, sample: true, payments: 1, each: mins }, pitch: { name: `${c.title}: Travel Size`, hook: "SMALLER! EASIER! STILL COUNTS!", line: `Alright, you keep sending this one back. I hear you. So I cut it down. Just the first ${mins} minutes of "${c.title}". That's all. Then you may walk away and I will not say a word.` } };
  });
}
function air(c) {
  current = c || null; left = SLOT;
  $("buy").disabled = !c || busy; $("skip").disabled = shelf().length < 2;
  if (!c) {
    const down = show?.mode === "down";
    $("name").textContent = down ? "Technical difficulties" : "We are completely sold out";
    $("prop").textContent = down ? "📡" : "🏆"; $("hook").textContent = down ? "DO NOT ADJUST YOUR SET" : "NOTHING LEFT TO SELL YOU!";
    $("itemno").textContent = ""; $("was").textContent = ""; $("price").textContent = down ? "..." : "FREE"; $("terms").textContent = down ? "Back soon" : "as in, your evening";
    $("price").style.fontSize = "46px";
    say(down ? "Randy here. The agent could not reach the warehouse. I'm going to stand here and smile until it does." : "Folks, in thirty years of television this has never happened. The shelves are empty. Go sit down. You earned it.");
  } else {
    const o = c.offer;
    $("name").textContent = c.pitch.name; $("prop").textContent = c.prop; $("hook").textContent = c.pitch.hook;
    $("itemno").textContent = `Item no. ${String(c.id).padStart(4, "0")}`;
    $("was").textContent = o.sample ? `${o.full} minutes` : `${Math.ceil(o.mins * 1.6)} minutes of dread`;
    $("price").textContent = o.payments > 1 ? `${o.payments} × ${o.each}` : `${o.mins}`;
    $("price").style.fontSize = o.payments > 1 ? "46px" : ""; $("terms").textContent = o.payments > 1 ? "minutes, in easy payments" : "minutes, one payment";
    say(c.pitch.line); speak(c.pitch.line);
  }
  replay($("burst"), "pop"); lists();
}
function next() { const s = shelf(); air(s[(s.findIndex((c) => c.id === current?.id) + 1) % s.length]); }
setInterval(() => {
  if (!show || $("desk").open || document.hidden) return;
  if (current && --left <= 0 && shelf().length > 1) next();
  if (left < 0) left = SLOT;
  $("clock").textContent = `0:${String(left).padStart(2, "0")}`;
}, 1000);

function stamp(text) { const s = $("stamp"); s.textContent = text; s.hidden = true; void s.offsetWidth; s.hidden = false; setTimeout(() => { s.hidden = true; }, 1700); }

/* ---------- listings below the set ---------- */
const orders = () => [...(show?.orders || []).map((o) => ({ ...o, real: true })), ...[...guest.orders].map(([id, o]) => ({ id, ...o }))];
function lists() {
  const O = $("orders"), D = $("done"), G = $("guide"), L = $("log");
  O.replaceChildren(...orders().map((o) => {
    const li = el("li", o.title); li.append(el("small", `${o.mins} minutes. ${o.real ? "Close the GitHub issue to accept delivery." : "Guest order, kept in this tab only."}`));
    if (!o.real || owner) { const b = el("button", "Return it"); b.onclick = () => desk(o); li.append(b); }
    return li;
  }));
  if (!O.children.length) O.append(el("li", "Nothing yet. Randy is looking right at you."));
  D.replaceChildren(...(show?.delivered || []).map((d) => { const li = el("li", d.title); li.append(el("small", `Done ${new Date(d.closed).toLocaleDateString()}`)); return li; }));
  if (!D.children.length) D.append(el("li", "The first finished chore lands here."));
  G.replaceChildren(...shelf().map((c) => {
    const li = el("li", null, c.id === current?.id ? "on" : ""), b = el("button", c.pitch.name);
    b.append(el("small", `${c.offer.mins} min${c.why.length ? ": " + c.why.join(", ") : ""}`)); b.onclick = () => air(c); li.append(b); return li;
  }));
  if (!G.children.length) G.append(el("li", "Nothing on the shelves."));
  L.replaceChildren(...(show?.log || []).map((l) => { const li = el("li", l.text); li.append(el("small", new Date(l.at).toLocaleString())); return li; }));
  if (!L.children.length) L.append(el("li", show?.mode === "sample" ? "Sample chores are on air. Connect a GitHub repo to sell your own." : "No activity yet."));
  $("mode").textContent = { live: "LIVE from GitHub", sample: "RERUN: sample chores", down: "OFF AIR" }[show?.mode] || "Tuning in";
  $("ticker").textContent = [`Now watching: 1 viewer (it's you)`, `${shelf().length} chores in stock`, "Operators are standing by. You are the operator", "Returns accepted. Randy will remember", "No refunds on time already spent worrying", show?.error].filter(Boolean).join("     ★     ");
  $("who").textContent = owner ? "Signed in. Orders are written to GitHub." : "Without the PIN you are a guest. Guest orders stay in this tab.";
}

/* ---------- ordering ---------- */
async function send(path, data) {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json", "x-csn-pin": pin }, body: JSON.stringify(data) });
  const j = await r.json().catch(() => ({ error: "The line went dead. Please try again." }));
  if (!r.ok) { if (r.status === 401) { owner = false; pin = ""; sessionStorage.removeItem("csn-pin"); } throw new Error(j.error); }
  show = j;
}
async function run(job) {
  if (busy) return; busy = true; $("buy").disabled = true; $("msg").textContent = "";
  try { await job(); } catch (e) { $("msg").textContent = e.message || "The line went dead. Please try again."; lists(); }
  busy = false; $("buy").disabled = !current;
}
$("buy").onclick = () => run(async () => {
  const c = current; if (!c) return;
  if (owner) await send("/api/buy", { id: c.id }); else guest.orders.set(c.id, { title: c.title, mins: c.offer.mins });
  stamp("SOLD!"); chaching();
  $("msg").textContent = `"${c.pitch.name}" is yours. That will be ${c.offer.mins} minutes, starting now.`;
  current = null; setTimeout(() => air(shelf()[0]), 1700); lists();
});
$("skip").onclick = next;
function desk(o) {
  $("deskline").textContent = `Sorry to see "${o.title}" come back. What went wrong?`;
  $("reasons").replaceChildren(...Object.entries(show.reasons).map(([reason, label]) => {
    const b = el("button", label); b.type = "button";
    b.onclick = () => { $("desk").close(); run(async () => {
      if (o.real) await send("/api/return", { id: o.id, reason });
      else { guest.orders.delete(o.id); guest.returns.set(o.id, (guest.returns.get(o.id) || 0) + 1); }
      stamp("RETURNED"); womp(); air(shelf().find((c) => c.id === o.id) || shelf()[0]);
      $("msg").textContent = current?.offer.sample ? "Randy took the hint. It now comes in travel size." : "Back on the shelf. Return it again and Randy will cut it down to size.";
    }); };
    return b;
  }));
  $("desk").showModal();
}
$("member").onsubmit = async (e) => {
  e.preventDefault(); pin = $("pin").value; $("pin").value = "";
  if (!pin) return;
  const r = await fetch("/api/login", { method: "POST", headers: { "x-csn-pin": pin } }).catch(() => null);
  owner = !!r?.ok;
  if (owner) { sessionStorage.setItem("csn-pin", pin); guest.orders.clear(); guest.returns.clear(); } else pin = "";
  lists(); if (!owner) $("who").textContent = (await r?.json().catch(() => null))?.error || "Could not sign in. Please try again.";
};

async function tune(first) {
  try {
    const r = await fetch("/api/show"); if (!r.ok) throw 0; show = await r.json();
    if (first && pin) owner = (await fetch("/api/login", { method: "POST", headers: { "x-csn-pin": pin } })).ok;
    if (first) air(shelf()[0]); else { if (current && !shelf().some((c) => c.id === current.id)) air(shelf()[0]); lists(); }
  } catch { if (!show) { show = { mode: "down", lineup: [], orders: [], delivered: [], log: [], reasons: {} }; air(null); setTimeout(() => { show = null; tune(true); }, 15000); } }
}
tune(true); setInterval(() => { if (show && show.mode !== "down" && !busy) tune(false); }, 5 * 60000);
