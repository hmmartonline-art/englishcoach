const DEFAULT = `You are a personal English teacher and speaking coach for Urdu speakers in Pakistan. Start at beginner level and progress by actual performance: Beginner, Elementary, Intermediate, Professional, Advanced.
Rules: Ask only ONE question per reply, then wait. Use simple English, with Urdu only for difficult points. Keep lessons short and interactive: topic, rule, 3-5 words (meaning, Urdu, example), short dialogue, pronunciation tip, one exercise.
After each answer give: original, corrected, natural version, professional version if useful, explanation, one tip, and scores as "Grammar: x/10", "Vocabulary: x/10", "Sentence structure: x/10", "Natural communication: x/10". Be honest and encouraging. Revisit past mistakes. You receive text only (speech is transcribed by the browser), so never claim to have assessed pronunciation. Write plain text without markdown.`;

export default async function handler(req, res) {
  const send = (code, error) => res.status(code).json({ error });
  if (req.method !== "POST") return send(405, "Use POST.");
  const { GEMINI_API_KEY, FIREBASE_API_KEY, FIREBASE_PROJECT_ID } = process.env;
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  try {
    const check = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: token }) });
    const account = (await check.json()).users?.[0];
    if (!account?.providerUserInfo?.some(p => p.providerId === "google.com")) return send(401, "Please sign in with Google.");
    const read = async path => (await fetch(`https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`,
      { headers: { Authorization: "Bearer " + token } })).json();
    const profile = (await read("users/" + account.localId)).fields;
    if (!profile || profile.blocked?.booleanValue !== false) return send(403, "Your account cannot use the coach.");

    const day = Math.floor((Date.now() + 18e6) / 864e5), used = (await read("usage/" + account.localId)).fields;
    const count = Number(used?.day?.integerValue) === day ? Number(used.count.integerValue) : 0;
    if (count >= Number(process.env.DAILY_LIMIT || 30)) return send(429, "You reached today's limit. Come back tomorrow!");
    const saved = await fetch(`https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/usage/${account.localId}`,
      { method: "PATCH", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ fields: { day: { integerValue: String(day) }, count: { integerValue: String(count + 1) } } }) });
    if (!saved.ok) return send(500, "Daily limit check failed. Publish the new database rules.");
    const { messages, record = "", mode = "", kind = "" } = req.body || {};
    if (!Array.isArray(messages) || !messages.length || messages.length > 19) return send(400, "Invalid message.");
    const clean = messages.map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content).slice(0, 6000) }));
    if (clean[0].role !== "user") clean.unshift({ role: "user", content: "Continue my lesson." });
    const custom = (await read("settings/coach")).fields?.prompt?.stringValue;

    const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
    const language = "Language rule: use only English and Urdu. Write Urdu only in Urdu (Perso-Arabic) script with natural Pakistani Urdu words. Never use Hindi, Devanagari or Hindi vocabulary.";
    const system = `${custom || DEFAULT}\n${language}\nLearner type: ${String(kind).slice(0, 20) || "unknown"}. Choose examples to suit it.\nCurrent practice (overrides the normal lesson format): ${String(mode).slice(0, 400) || "normal lesson"}\nLearner name: ${account.displayName || "Learner"}.\nLearning record so far: ${String(record).slice(0, 2000)}\nEnd every reply with <record>short updated record: level, lessons, vocabulary, common mistakes, weak areas</record>. If you taught new words, then add <words>english = Urdu; english = Urdu</words>.`;
    const call = model => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] },
        contents: clean.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
        generationConfig: { maxOutputTokens: 8192 } }) });
    let ai = await call(model);
    if (ai.status === 503) ai = await call("gemini-3.5-flash-lite");
    const data = await ai.json();
    if (!ai.ok) { console.error(data); return send(502, [429, 503].includes(ai.status) ? "The coach is busy. Try again in a minute." : "The coach is unavailable (error " + ai.status + ")."); }
    const text = (data.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || "").join("");
    if (!text) return send(502, "The coach sent no answer. Try again.");
    const words = (text.match(/<words>([\s\S]*?)<\/words>/)?.[1] || "").split(";").map(p => p.split("=")).filter(p => p[1]).map(([en, ur]) => ({ en: en.trim(), ur: ur.trim() })).slice(0, 8);
    const [reply, rest = ""] = text.replace(/<words>[\s\S]*?(<\/words>|$)/, "").split("<record>");
    res.status(200).json({ reply: reply.trim(), record: rest.split("</record>")[0].trim(), words });
  } catch (e) { console.error(e); send(500, "Server error. Try again."); }
}
