import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, serverTimestamp, increment } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL } from "./config.js";
import roles from "./roles.js";
const today = () => Math.floor((Date.now() + 18e6) / 864e5);
let stats = {}, words = [], kind = "", voice = false, rec;


const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getFirestore(app);
const $ = id => document.getElementById(id);
let user, messages = [], record = "", mode = "", busy = false;

const fail = e => { $("msg").textContent = "Something went wrong: " + e.message + " | Domain: " + location.hostname + " | Project: " + firebaseConfig.projectId; };const show = page => ["home","coach","admin"].forEach(p => $(p).hidden = p !== page);
const login = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(fail);
$("auth").onclick = () => user ? signOut(auth) : login();
$("tabHome").onclick = () => show("home");
$("tabCoach").onclick = () => show("coach");
$("tabAdmin").onclick = () => { show("admin"); loadAdmin().catch(fail); };

onAuthStateChanged(auth, async u => {
  user = u; messages = []; record = ""; mode = ""; stats = {}; words = []; kind = ""; stopVoice(); showCert(); $("homework").textContent = ""; $("msg").textContent = "";
  $("auth").textContent = u ? "Sign out" : "Sign in with Google";
  $("tabCoach").hidden = !u;
  $("tabAdmin").hidden = !(u && u.email === ADMIN_EMAIL);
  draw(); if (!u) return show("home");
  try {
    const ref = doc(db, "users", u.uid), snap = await getDoc(ref);
    const info = { name: u.displayName || "Learner", email: u.email, lastActive: serverTimestamp() };
    if (snap.exists()) await updateDoc(ref, info);
    else await setDoc(ref, { ...info, blocked: false, answers: 0 });
    const chat = (await getDoc(doc(db, "chats", u.uid))).data();
    messages = chat?.messages || []; record = chat?.record || ""; mode = chat?.mode || ""; stats = chat?.stats || {}; words = chat?.words || []; kind = chat?.kind || "";
    const me = snap.data() || {}; showCert(me.cert, info.name);
    if (me.batch) { const hw = (await getDoc(doc(db, "settings", "hw-" + me.batch))).data(); if (hw?.task) $("homework").textContent = "📌 Homework: " + hw.task; }
    draw(); show("coach");
    if (!messages.length) await ask("Start my English coaching.");
  } catch (e) { fail(e); }
});

function draw() {
  for (const b of $("kind").querySelectorAll("button")) b.className = b.textContent === kind ? "on" : "";
  $("chat").replaceChildren(...messages.map(m => {
    const d = document.createElement("div"); d.className = m.role; d.dir = "auto"; d.textContent = m.content; return d;
  }));
  $("record").textContent = record || "No record yet.";
  const scores = messages.flatMap(m => m.role === "assistant" ? [...m.content.matchAll(/(?:Grammar|Vocabulary|Sentence structure|Natural communication):\D{0,5}(\d+)\s*\/\s*10/gi)].map(x => +x[1]) : []);
  let day = today(), streak = 0; if (!stats[day]) day--;
  while (stats[day--]) streak++;
  $("streak").textContent = `🔥 ${streak} day streak. Bars show your answers in the last 14 days.`;
  $("bars").replaceChildren(...Array.from({ length: 14 }, (_, i) => {
    const b = document.createElement("i"), s = stats[today() - 13 + i];
    b.style.height = Math.min(100, (s?.n || 0) * 5) + "%";
    b.title = s ? `${s.n} answers${s.c ? ", score " + (s.sum / s.c).toFixed(1) : ""}` : "No practice";
    return b;
  }));
  $("cards").replaceChildren(...words.map(w => {
    const b = document.createElement("button"); b.textContent = w.en; b.dir = "auto";
    b.onclick = () => b.textContent = b.textContent === w.en ? w.ur : w.en; return b;
  }));
  const count = messages.filter(m => m.role === "user").length;
  $("stats").textContent = `Recent messages: ${count}. Average score: ${scores.length ? (scores.reduce((a,b)=>a+b,0)/scores.length).toFixed(1) + " out of 10" : "not scored yet"}.`;
}

async function ask(text) {
  if (busy || !text) return;
  busy = true; $("send").disabled = true; $("msg").textContent = "";
  const uid = user.uid, next = [...messages, { role: "user", content: text }];
  try {
    const res = await fetch("/api/chat", { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + await user.getIdToken() },
      body: JSON.stringify({ messages: next.slice(-19), record, mode, kind }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (user?.uid !== uid) return;
    messages = [...next, { role: "assistant", content: data.reply }].slice(-60);
    record = data.record || record;
    const s = stats[today()] || { n: 0, sum: 0, c: 0 }; s.n++;
    for (const x of data.reply.matchAll(/(?:Grammar|Vocabulary|Sentence structure|Natural communication):\D{0,5}(\d+)\s*\/\s*10/gi)) { s.sum += +x[1]; s.c++; }
    stats[today()] = s;
    for (const w of data.words || []) if (!words.some(o => o.en === w.en)) words.push(w);
    words = words.slice(-200);
    $("input").value = ""; draw();
    await setDoc(doc(db, "chats", uid), { messages, record, mode, stats, words, kind });
    if (voice) speak(data.reply.replace(/[\u0600-\u06FF]+/g, ""), listen);
    await updateDoc(doc(db, "users", uid), { answers: increment(1), lastActive: serverTimestamp() });
  } catch (e) { stopVoice(); fail(e); }
  finally { busy = false; $("send").disabled = false; }
}
$("send").onclick = () => ask($("input").value.trim());

function group(title, names, make) {
  const d = document.createElement("details"), h = document.createElement("summary"); h.textContent = title; d.append(h);
  for (const name of names) {
    const b = document.createElement("button"); b.textContent = name;
    b.onclick = () => { if (!user) return login(); if (busy) return; show("coach"); const [m, text] = make(name); mode = m; ask(text); $("chat").scrollIntoView(); };
    d.append(b);
  }
  $("side").append(d);
}
for (const [title, list] of Object.entries(roles)) group(title, list.split(";"), n => {
  const [ai, you] = n.split(" and ");
  const text = you ? `Role-play: you are the ${ai}, I am the ${you}.` : `Role-play: ${n}.`;
  return [text + " Stay in character, one question at a time. Briefly correct my reply, then continue. Skip scores.", text];
});
group("⏳ Tenses", ["Present","Past","Future"].flatMap(t => ["Simple","Continuous","Perfect","Perfect Continuous"].map(a => `${t} ${a}`)),
  n => [`Tense lesson ${n}: use, positive, negative, question, Urdu meaning, 3 examples, then one exercise at a time.`, `Teach me the ${n} tense.`]);
group("📖 Long Paragraphs", ["Daily life","Education","Technology","Health","Travel","Workplace","A short story"],
  n => [`Reading practice: an original 150-250 word paragraph on ${n} at learner level, 5 hard words with Urdu meanings, then one question at a time.`, `Give me a long paragraph about ${n}.`]);
const levels = ["Beginner","Elementary","Intermediate","Professional","Advanced"];
group("📝 Tests", ["Placement test", ...levels.map(l => l + " level test")],
  n => [n === "Placement test" ? "Placement test: ask 8 questions of rising difficulty, one at a time, without corrections, then state the level: " + levels.join(", ") + ". Save it in the record." : `${n}: 10 questions one at a time without help, then a score and pass (7 or more) or fail.`, `Start my ${n}.`]);
group("🔁 Revision", ["Revise my mistakes","Revise my vocabulary","Back to normal lesson"],
  n => [n.startsWith("Back") ? "" : n + " using my learning record, one exercise at a time.", n]);

const tools = document.createElement("div");
for (const [id, label] of [["progress","📈 My progress"],["vocab","📒 My words"],["say","🎤 Pronunciation"],["cert","🏆 My certificate"]]) {
  const b = document.createElement("button"); b.textContent = label;
  b.onclick = () => { if (!user) return login(); show("coach"); $(id).open = true; $(id).scrollIntoView(); };
  tools.append(b);
}
$("side").prepend(tools);

function showCert(level, name) {
  $("certificate").className = level ? "won" : "";
  $("certificate").textContent = level ? `Certificate of Achievement\n${name}\nhas completed the ${level} English level\nSpeakswise` : "Take a level test. Your teacher reviews it and awards your certificate.";
  $("print").hidden = !level;
}
$("print").onclick = () => print();

const lines = ["Could you please explain this topic again?","I have been teaching for five years.","May I know the price of this shirt?","We will discuss the results in the meeting.","The weather is very pleasant today."];
let line = 0;
const speak = (text, done) => { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = "en-US"; u.rate = .85; u.onend = () => done?.(); speechSynthesis.speak(u); };
$("hear").onclick = () => speak($("target").value);
$("next").onclick = () => { $("target").value = lines[++line % lines.length]; $("result").textContent = ""; };
$("try").onclick = () => {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) return $("result").textContent = "Please use Google Chrome for this.";
  const r = new R(); r.lang = "en-US";
  r.onresult = e => {
    const clean = t => t.toLowerCase().replace(/[^a-z' ]/g, "").split(" ").filter(Boolean);
    const said = e.results[0][0].transcript, heard = clean(said), want = clean($("target").value);
    const missed = want.filter(w => !heard.includes(w));
    $("result").textContent = `I heard: “${said}”. Match: ${Math.round(100 * (want.length - missed.length) / (want.length || 1))}%. ${missed.length ? "Practise: " + missed.join(", ") : "Well done!"}`;
  };
  r.onerror = e => $("result").textContent = "Microphone: " + e.error;
  r.start();
};
for (const b of $("kind").querySelectorAll("button")) b.onclick = async () => {
  kind = b.textContent; draw();
  try { await setDoc(doc(db, "chats", user.uid), { kind }, { merge: true }); } catch (e) { fail(e); }
};
group("🎒 For Students", ["Ask questions in class","Viva practice","Project presentation","Write an application","Essay correction","CV help","Mock job interview"],
  n => [`Student practice: ${n}. Guide step by step, one question at a time. Correct any writing and explain why.`, `Help me with: ${n}.`]);
group("👔 For Professionals", ["Professional email writer","Check my message","Meeting practice","Presentation feedback","Negotiation practice"],
  n => [`Professional practice: ${n}. If I send text, correct it and give a polished professional version. You only see text, so judge wording, not voice.`, `Help me with: ${n}.`]);
group("🗂️ Field Vocabulary", ["Teaching","IT","Medicine","Business","Banking"],
  n => [`Teach ${n} vocabulary, 5 words at a time with Urdu meanings and examples, then one exercise.`, `Teach me ${n} words.`]);
group("⭐ Daily Practice", ["10-minute daily lesson","Writing checker","Listening practice"],
  n => [n === "Listening practice" ? "Give a short dialogue, tell me to press Listen, then ask one question at a time." : n === "Writing checker" ? "Writing checker: ask me to paste my text, then correct it and explain each mistake." : "A short 10-minute lesson: one grammar point, 3 words, 3 quick exercises one at a time.", `Start: ${n}.`]);

const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
function stopVoice() {
  voice = false; rec?.abort(); speechSynthesis.cancel(); $("voice").textContent = "🎙 Start voice conversation";
}
function listen() {
  if (!voice) return;
  let heard = false;
  rec = new Rec(); rec.lang = "en-US";
  rec.onresult = e => { heard = true; ask(e.results[0][0].transcript); };
  rec.onend = () => { if (!heard) stopVoice(); };
  rec.start();
}
$("voice").onclick = () => {
  if (voice) return stopVoice();
  if (!Rec) return fail(new Error("Voice needs Google Chrome."));
  if (busy) return;
  voice = true; $("voice").textContent = "⏹ Stop voice conversation";
  mode = "Voice conversation: reply in two short simple English sentences, gently correct mistakes, ask one question, no scores.";
  ask("Let us have a spoken conversation.");
};

$("assign").onclick = () => {
  const b = $("batch").value.trim(); if (!b) return;
  setDoc(doc(db, "settings", "hw-" + b), { task: $("task").value }).then(() => $("msg").textContent = "Homework saved.").catch(fail);
};

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
$("mic").hidden = !SR;
$("mic").onclick = () => {
  const r = new SR(); r.lang = "en-US";
  r.onresult = e => $("input").value += e.results[0][0].transcript + " ";
  r.onerror = e => fail(new Error("Microphone: " + e.error));
  r.start();
};
$("listen").onclick = () => {
  const last = messages.findLast(m => m.role === "assistant"); if (!last) return;
  speechSynthesis.cancel();
  const s = new SpeechSynthesisUtterance(last.content); s.lang = "en-US"; s.rate = .85;
  speechSynthesis.speak(s);
};

async function loadAdmin() {
  const list = (await getDocs(collection(db, "users"))).docs;
  $("totals").textContent = `${list.length} signed up, ${list.filter(d => d.data().blocked).length} blocked.`;
  $("rows").replaceChildren(...list.map(d => {
    const u = d.data(), tr = document.createElement("tr");
    [u.name, u.email, u.answers, u.lastActive?.toDate().toLocaleDateString() || ""].forEach(v => tr.insertCell().textContent = v);
    const cell = tr.insertCell();
    const btn = (label, fn) => { const b = document.createElement("button"); b.textContent = label; b.onclick = () => fn().catch(fail); cell.append(b); };
    for (const [key, hint] of [["batch","Class"],["cert","Certificate level"]]) {
      const i = document.createElement("input"); i.placeholder = hint; i.value = u[key] || ""; i.size = 12;
      i.onchange = () => updateDoc(d.ref, { [key]: i.value.trim() }).then(() => $("msg").textContent = "Saved.").catch(fail);
      cell.append(i);
    }
    btn("View", async () => {
      const c = (await getDoc(doc(db, "chats", d.id))).data();
      $("view").hidden = false;
      $("view").textContent = c ? `${u.name}\n\n${c.record}\n\n` + c.messages.map(m => `${m.role}: ${m.content}`).join("\n\n") : "No lessons yet.";
    });
    btn(u.blocked ? "Unblock" : "Block", async () => { await updateDoc(d.ref, { blocked: !u.blocked }); await loadAdmin(); });
    btn("Delete lessons", async () => {
      if (cell.dataset.sure) { await deleteDoc(doc(db, "chats", d.id)); $("msg").textContent = "Lessons deleted."; delete cell.dataset.sure; }
      else { cell.dataset.sure = 1; $("msg").textContent = "Press Delete lessons again to confirm."; }
    });
    return tr;
  }));
  $("prompt").value = (await getDoc(doc(db, "settings", "coach"))).data()?.prompt || "";
}
$("save").onclick = () => setDoc(doc(db, "settings", "coach"), { prompt: $("prompt").value })
  .then(() => $("msg").textContent = "Instructions saved.").catch(fail);
