/* 各種修改：每個函式收 (成員資料, 參數)，直接改資料，回傳「欄位、改前、改後」清單給預覽用。
   中文寫在最外層；英文、日文寫在 en / ja 裡（資料紙條的 icon、pattern 只放中文那份，英日文自動沿用）。 */
const LANGS = { zh: "中文", en: "English", ja: "日本語" };
const show = (v) => (v === undefined || v === null || v === "" ? "（空白）" : Array.isArray(v) ? v.join("\n\n") : String(v));
const target = (prof, lang) => (lang === "zh" ? prof : (prof[lang] = prof[lang] || {}));

function name(prof, { name, enName, credit }) {
  const out = [];
  for (const [k, v, label] of [["name", name, "中文名"], ["enName", enName, "英文名"], ["credit", credit, "作品署名"]]) {
    if (v == null) continue;
    out.push([label, prof[k], v]);
    prof[k] = v;
  }
  return out;
}

/* lang：zh / en / ja 只改那一種語言；all（指令沒填語言）= 改中文，再把 tr 裡翻好的英文、日文一起寫進去 */
const plan = (lang, zh, tr) => (lang !== "all" ? [[lang, zh]]
  : [["zh", zh], ...["en", "ja"].filter((l) => tr && tr[l] != null).map((l) => [l, tr[l]])]);

function quote(prof, { lang, text, tr }) {
  const out = [];
  for (const [l, v] of plan(lang, text, tr)) {
    const t = target(prof, l);
    out.push([`成員的話（${LANGS[l]}）`, t.quote, v]);
    t.quote = v;
  }
  return out;
}

function story(prof, { lang, paragraphs, tr }) {
  const out = [];
  for (const [l, v] of plan(lang, paragraphs, tr)) {
    const t = target(prof, l);
    out.push([`故事背景（${LANGS[l]}）`, t.story, v]);
    t.story = v;
  }
  return out;
}

function fact(prof, { lang, slot, label, value, icon, pattern, tr }) {
  const i = slot - 1, out = [];
  prof.facts = prof.facts || [];
  while (prof.facts.length <= i) prof.facts.push({ label: "", value: "", icon: "*", pattern: ["dots", "grid", "dash"][prof.facts.length % 3] });
  const base = prof.facts[i];
  if (icon != null) { out.push([`紙條 ${slot} 圖案`, base.icon, icon]); base.icon = icon; }
  if (pattern != null) { out.push([`紙條 ${slot} 底紋`, base.pattern, pattern]); base.pattern = pattern; }
  for (const [l, v] of plan(lang, { label, value }, tr)) {
    let f = base;
    if (l !== "zh") {
      const t = target(prof, l);
      t.facts = t.facts || [];
      while (t.facts.length <= i) t.facts.push({});   // 中間沒翻的先留空位，網站會顯示中文
      f = t.facts[i];
    }
    if (v.label != null) { out.push([`紙條 ${slot} 標籤（${LANGS[l]}）`, f.label, v.label]); f.label = v.label; }
    if (v.value != null) { out.push([`紙條 ${slot} 內容（${LANGS[l]}）`, f.value, v.value]); f.value = v.value; }
  }
  return out;
}

function social(prof, { platform, url, handle }) {
  prof.social = prof.social || [];
  let s = prof.social.find((x) => x.platform === platform);
  if (!s) { s = { platform, handle: "", url: "" }; prof.social.push(s); }
  const out = [];
  if (url != null) {
    const v = /^(none|清空|-)$/i.test(url.trim()) ? "" : url.trim();
    out.push([`${platform} 網址`, s.url, v]); s.url = v;
  }
  if (handle != null) { out.push([`${platform} 帳號名稱`, s.handle, handle]); s.handle = handle; }
  if (!s.url) prof.social = prof.social.filter((x) => x !== s);   // 沒有網址就不顯示，整筆拿掉，JSON 不留空值
  if (!prof.social.length) delete prof.social;
  return out;
}

/* 刪除。item：fact 紙條、quote 成員的話、story 故事背景、social 社群連結、credit 作品署名
   lang 是 all（沒填）時三種語言一起刪；指定語言只刪那一種。
   紙條比較特別：中文刪掉＝整張紙條（含翻譯）拿掉、後面往前補；只刪英文或日文＝清掉翻譯，網站改顯示中文 */
const DELETED = "（刪除）";
function remove(prof, { item, slot, platform, lang }) {
  const out = [];
  const langs = lang === "all" ? ["zh", "en", "ja"] : [lang];
  if (item === "fact") {
    const i = slot - 1;
    const txt = (f) => (f && (f.label || f.value) ? `${f.label || ""}：${f.value || ""}` : null);
    if (lang === "all" || lang === "zh") {
      if (!prof.facts || !prof.facts[i]) return out;
      out.push([`紙條 ${slot}（中文）`, txt(prof.facts[i]), DELETED]);
      prof.facts.splice(i, 1);
      for (const l of ["en", "ja"]) {
        const fs = prof[l]?.facts;
        if (!fs || !fs[i]) continue;
        if (txt(fs[i])) out.push([`紙條 ${slot}（${LANGS[l]}）`, txt(fs[i]), DELETED]);
        fs.splice(i, 1);
      }
    } else {
      const f = prof[lang]?.facts?.[i];
      if (!txt(f)) return out;
      out.push([`紙條 ${slot}（${LANGS[lang]}）`, txt(f), "（清除翻譯，改顯示中文）"]);
      prof[lang].facts[i] = {};
    }
  } else if (item === "quote" || item === "story") {
    for (const l of langs) {
      const t = l === "zh" ? prof : prof[l];
      if (!t || t[item] == null) continue;
      out.push([`${item === "quote" ? "成員的話" : "故事背景"}（${LANGS[l]}）`, t[item], DELETED]);
      delete t[item];
    }
  } else if (item === "social") {
    const s = (prof.social || []).find((x) => x.platform === platform);
    if (!s) return out;
    out.push([`${platform} 社群連結`, s.url || s.handle, DELETED]);
    prof.social = prof.social.filter((x) => x !== s);
  } else if (item === "credit") {
    if (prof.credit == null) return out;
    out.push(["作品署名", prof.credit, DELETED]);
    delete prof.credit;
  } else if (item === "avatar" || item === "fullBody") {
    if (!prof[item]) return out;
    out.push([item === "avatar" ? "頭像" : "全身照", prof[item], "（改回網站原本的圖）"]);
    delete prof[item];
  }
  prune(prof);
  return out;
}

/* 調整順序：item 是 fact（紙條，英日文翻譯跟著一起移）或 social（社群連結）；from、to 是第幾個（從 1 開始） */
function move(prof, { item, from, to }) {
  const out = [];
  const list = item === "fact" ? prof.facts : prof.social;
  if (!Array.isArray(list) || !list[from - 1]) return out;
  const n = list.length, t = Math.min(Math.max(to, 1), n);
  if (t === from) return out;
  const label = item === "fact" ? (f) => `${f.label || ""}：${f.value || ""}` : (s) => s.platform;
  const numbered = (arr) => arr.map((x, i) => `${i + 1}. ${label(x)}`).join("\n");
  const mv = (arr) => { const [x] = arr.splice(from - 1, 1); arr.splice(t - 1, 0, x); };
  const before = numbered(list);
  mv(list);
  if (item === "fact") {
    for (const l of ["en", "ja"]) {
      const fs = prof[l]?.facts;
      if (!Array.isArray(fs)) continue;
      while (fs.length < n) fs.push({});   // 補齊空位，翻譯才能跟中文紙條一起移
      mv(fs);
    }
  }
  out.push([item === "fact" ? "紙條順序" : "社群連結順序", before, numbered(list)]);
  prune(prof);
  return out;
}

/* 存檔前整理：拿掉空字串、翻譯紙條尾巴的空位、空陣列、空的 en / ja（中間的空位要留著，才能跟中文紙條對齊） */
const PLACEHOLDER = /^[\s\-—–－_]*$/;   // 空白、或只有 --- 這種佔位符號，都當成沒填
const isBlank = (x) => x == null || (typeof x === "string" && PLACEHOLDER.test(x));
function prune(prof) {
  const blank = isBlank;
  const cleanStory = (o) => { if (Array.isArray(o.story)) { o.story = o.story.filter((p) => !blank(p)); if (!o.story.length) delete o.story; } };
  const empty = (o) => !Object.keys(o).length;
  const strip = (o) => { for (const k of Object.keys(o)) if (blank(o[k])) delete o[k]; return o; };
  strip(prof);
  cleanStory(prof);
  if (Array.isArray(prof.social)) { prof.social = prof.social.filter((s) => !blank(s.url)).map(strip); if (!prof.social.length) delete prof.social; }
  if (Array.isArray(prof.facts)) { prof.facts.forEach(strip); if (!prof.facts.length) delete prof.facts; }
  for (const l of ["en", "ja"]) {
    const t = prof[l];
    if (!t) continue;
    strip(t);
    if (Array.isArray(t.facts)) {
      t.facts = t.facts.map(strip);
      if (prof.facts) t.facts.length = Math.min(t.facts.length, prof.facts.length);   // 中文已經沒有的紙條，翻譯也不用留
      while (t.facts.length && empty(t.facts.at(-1))) t.facts.pop();
      if (!t.facts.length) delete t.facts;
    }
    cleanStory(t);
    if (empty(t)) delete prof[l];
  }
  return prof;
}

/* 換圖：圖片檔已經先傳上 GitHub，這裡只把路徑寫進 profiles.json（網站讀到就換掉 data.js 裡的預設圖） */
function image(prof, { kind, path, label }) {
  const out = [[label, prof[kind] || "網站原本的圖", "新的圖（見下方預覽）"]];
  prof[kind] = path;
  return out;
}

/* 給 /profile show 用：把某語言看到的內容整理成文字 */
function summary(prof, lang) {
  const t = lang === "zh" ? prof : prof[lang] || {};
  const facts = (t.facts || prof.facts || []).map((f, i) => {
    const b = (prof.facts || [])[i] || {};
    return `${i + 1}. ${show(f.label)}：${show(f.value)}　（圖案 ${b.icon || "-"}、底紋 ${b.pattern || "-"}）`;
  });
  const socials = (prof.social || []).map((s, i) => `${i + 1}. ${s.platform}：${s.url || "（未填，不顯示）"}`);
  return [
    `**${prof.name || ""}**　${prof.enName || ""}　署名：${prof.credit || prof.name || ""}`,
    `**成員的話**（${LANGS[lang]}）\n${show(t.quote)}`,
    `**資料紙條**（${LANGS[lang]}）\n${facts.join("\n") || "（沒有）"}`,
    `**故事背景**（${LANGS[lang]}）\n${show(t.story)}`,
    `**社群連結**\n${socials.join("\n") || "（沒有）"}`,
    `**圖片**\n・頭像：${prof.avatar ? "已用機器人換過" : "網站原本的圖"}\n・全身照：${prof.fullBody ? "已用機器人換過" : "網站原本的圖"}`,
  ].join("\n\n");
}

module.exports = { LANGS, show, edits: { name, quote, story, fact, social, remove, move, image }, summary, prune, isBlank };
