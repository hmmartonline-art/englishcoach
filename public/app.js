import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, serverTimestamp, increment } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL } from "./config.js";

const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getFirestore(app);
const $ = id => document.getElementById(id);
let user, messages = [], record = "", mode = "", busy = false;

const fail = e => { $("msg").textContent = "Something went wrong: " + e.message; };
const show = page => ["home","coach","admin"].forEach(p => $(p).hidden = p !== page);
const login = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(fail);
$("auth").onclick = () => user ? signOut(auth) : login();
$("tabHome").onclick = () => show("home");
$("tabCoach").onclick = () => show("coach");
$("tabAdmin").onclick = () => { show("admin"); loadAdmin().catch(fail); };

onAuthStateChanged(auth, async u => {
  user = u; messages = []; record = ""; mode = ""; $("msg").textContent = "";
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
    messages = chat?.messages || []; record = chat?.record || ""; mode = chat?.mode || "";
    draw(); show("coach");
    if (!messages.length) await ask("Start my English coaching.");
  } catch (e) { fail(e); }
});

function draw() {
  $("chat").replaceChildren(...messages.map(m => {
    const d = document.createElement("div"); d.className = m.role; d.dir = "auto"; d.textContent = m.content; return d;
  }));
  $("record").textContent = record || "No record yet.";
  const scores = messages.flatMap(m => m.role === "assistant" ? [...m.content.matchAll(/(?:Grammar|Vocabulary|Sentence structure|Natural communication):\D{0,5}(\d+)\s*\/\s*10/gi)].map(x => +x[1]) : []);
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
      body: JSON.stringify({ messages: next.slice(-19), record, mode }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    if (user?.uid !== uid) return;
    messages = [...next, { role: "assistant", content: data.reply }].slice(-60);
    record = data.record || record;
    $("input").value = ""; draw();
    await setDoc(doc(db, "chats", uid), { messages, record, mode });
    await updateDoc(doc(db, "users", uid), { answers: increment(1), lastActive: serverTimestamp() });
  } catch (e) { fail(e); }
  finally { busy = false; $("send").disabled = false; }
}
$("send").onclick = () => ask($("input").value.trim());

function chips(box, items, make) {
  $(box).replaceChildren(...items.map(name => {
    const b = document.createElement("button"); b.textContent = name;
    b.onclick = () => { if (busy) return; const [m, text] = make(name); mode = m; ask(text); };
    return b;
  }));
}
chips("roles", ["Student and teacher","Teacher and student","Doctor and patient","Patient and doctor","Shopkeeper and customer","Customer and shopkeeper","Job interviewer and candidate","Principal and HOD","Waiter and guest","Bank officer and client","Immigration officer and traveller","Hotel receptionist and guest","Police officer and citizen","Phone call with a friend"],
  n => { const [ai, me] = n.split(" and "); const text = me ? `Role-play: you are the ${ai}, I am the ${me}.` : `Role-play: ${n}.`;
    return [text + " Stay in character, one short line or question at a time. After my reply, give a brief correction, then continue. Skip scores.", text]; });
chips("tenses", ["Present Simple","Present Continuous","Present Perfect","Present Perfect Continuous","Past Simple","Past Continuous","Past Perfect","Past Perfect Continuous","Future Simple","Future Continuous","Future Perfect","Future Perfect Continuous"],
  n => [`Tense lesson: ${n}. Explain use, structure (positive, negative, question), Urdu meaning and 3 examples, then give one exercise at a time.`, `Teach me the ${n} tense.`]);
chips("paras", ["Daily life","Education","Technology","Health","Travel","Workplace","A short story"],
  n => [`Reading practice: write an original paragraph of 150 to 250 words about ${n} at the learner's level, then list 5 hard words with Urdu meanings and ask one comprehension question at a time.`, `Give me a long paragraph to practise: ${n}.`]);
const free = document.createElement("button"); free.textContent = "Back to normal lesson";
free.onclick = () => { if (!busy) { mode = ""; ask("Continue my normal lesson."); } };
$("chat").before(free);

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
