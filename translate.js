/* 自動翻譯：用 Google 翻譯網頁版的免費介面（非官方，不用金鑰）。
   Google 改介面或擋太多次時會失敗，失敗時呼叫端只改中文、不會卡住。 */
const TARGETS = { en: "en", ja: "ja" };

async function translate(text, to) {
  if (!text || !String(text).trim()) return text;
  const r = await fetch("https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-TW&tl=" + TARGETS[to] + "&dt=t", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "User-Agent": "Mozilla/5.0" },
    body: new URLSearchParams({ q: text }),
  });
  if (!r.ok) throw new Error(`Google 翻譯 ${r.status}`);
  const j = await r.json();
  return j[0].map((x) => x[0]).join("").trim();
}

/* 把同一組中文翻成英文、日文：{ en: [...], ja: [...] }，順序跟 texts 一樣 */
async function translateAll(texts) {
  const out = {};
  for (const l of Object.keys(TARGETS)) {
    out[l] = [];
    for (const t of texts) out[l].push(await translate(t, l));
  }
  return out;
}

module.exports = { translate, translateAll };
