/* 自動翻譯：用免費、不用金鑰的翻譯介面（非官方）。
   有好幾個來源，一個被擋（例如 Google 回 429）就自動換下一個；
   全部失敗時呼叫端只改中文、不會卡住。 */
const SRC = "zh-TW";
const TIMEOUT = 10000;

async function get(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { "User-Agent": "Mozilla/5.0", ...opts.headers }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const gtxText = (j) => j[0].map((x) => x[0]).join("");

/* MyMemory 一次最多約 500 字，長的段落按句子切開 */
function chunks(text, max = 450) {
  if (text.length <= max) return [text];
  const out = [];
  let cur = "";
  for (const s of text.match(/[^。！？!?\n]+[。！？!?\n]*/g) || [text]) {
    if (cur && (cur + s).length > max) { out.push(cur); cur = ""; }
    cur += s;
    while (cur.length > max) { out.push(cur.slice(0, max)); cur = cur.slice(max); }
  }
  if (cur) out.push(cur);
  return out;
}

const PROVIDERS = [
  { name: "google-apis", run: async (t, to) => gtxText(await get(
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${SRC}&tl=${to}&dt=t`,
    { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body: new URLSearchParams({ q: t }) })) },
  { name: "google-clients5", run: async (t, to) => {
    const j = await get(`https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${SRC}&tl=${to}&q=${encodeURIComponent(t)}`);
    return [j].flat(2).filter((x) => typeof x === "string")[0];
  } },
  { name: "google-com", run: async (t, to) => gtxText(await get(
    `https://translate.google.com/translate_a/single?client=gtx&sl=${SRC}&tl=${to}&dt=t&q=${encodeURIComponent(t)}`)) },
  { name: "mymemory", run: async (t, to) => {
    const parts = [];
    for (const c of chunks(t)) {
      const j = await get(`https://api.mymemory.translated.net/get?langpair=${SRC}|${to}&q=${encodeURIComponent(c)}`);
      if (j.responseStatus != 200 || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(j.responseData?.translatedText || "")) throw new Error(`MyMemory ${j.responseStatus}`);
      parts.push(j.responseData.translatedText);
    }
    return parts.join(to === "en" ? " " : "");
  } },
];

let preferred = 0;   // 上次成功的來源，下次先用它

async function translate(text, to) {
  if (!text || !String(text).trim()) return text;
  const errors = [];
  for (let k = 0; k < PROVIDERS.length; k++) {
    const i = (preferred + k) % PROVIDERS.length;
    const p = PROVIDERS[i];
    try {
      const out = await p.run(text, to);
      if (!out || !String(out).trim()) throw new Error("空的結果");
      if (i !== preferred) console.log(`翻譯改用 ${p.name}`);
      preferred = i;
      return String(out).trim();
    } catch (e) {
      errors.push(`${p.name}: ${e.message}`);
    }
  }
  throw new Error("所有翻譯來源都失敗（" + errors.join("；") + "）");
}

/* 把同一組中文翻成英文、日文：{ en: [...], ja: [...] }，順序跟 texts 一樣 */
async function translateAll(texts) {
  const out = {};
  for (const l of ["en", "ja"]) {
    out[l] = [];
    for (const t of texts) out[l].push(await translate(t, l));
  }
  return out;
}

module.exports = { translate, translateAll, PROVIDERS };
