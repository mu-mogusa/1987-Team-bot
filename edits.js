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

function quote(prof, { lang, text }) {
  const t = target(prof, lang);
  const out = [[`成員的話（${LANGS[lang]}）`, t.quote, text]];
  t.quote = text;
  return out;
}

function story(prof, { lang, paragraphs }) {
  const t = target(prof, lang);
  const out = [[`故事背景（${LANGS[lang]}）`, t.story, paragraphs]];
  t.story = paragraphs;
  return out;
}

function fact(prof, { lang, slot, label, value, icon, pattern }) {
  const i = slot - 1, out = [];
  prof.facts = prof.facts || [];
  while (prof.facts.length <= i) prof.facts.push({ label: "", value: "", icon: "*", pattern: ["dots", "grid", "dash"][prof.facts.length % 3] });
  const base = prof.facts[i];
  if (icon != null) { out.push([`紙條 ${slot} 圖案`, base.icon, icon]); base.icon = icon; }
  if (pattern != null) { out.push([`紙條 ${slot} 底紋`, base.pattern, pattern]); base.pattern = pattern; }
  let f = base;
  if (lang !== "zh") {
    const t = target(prof, lang);
    t.facts = t.facts || [];
    while (t.facts.length <= i) t.facts.push({ label: "", value: "" });
    f = t.facts[i];
  }
  if (label != null) { out.push([`紙條 ${slot} 標籤（${LANGS[lang]}）`, f.label, label]); f.label = label; }
  if (value != null) { out.push([`紙條 ${slot} 內容（${LANGS[lang]}）`, f.value, value]); f.value = value; }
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

/* 刪除：item 是 fact（紙條，三種語言一起刪，後面的往前補）、quote、story、social、credit */
const DELETED = "（刪除）";
function remove(prof, { item, slot, platform, lang }) {
  const out = [];
  const tidy = (o, k) => { if (Array.isArray(o[k]) && !o[k].length) delete o[k]; };
  const dropEmptyLang = (l) => { if (prof[l] && !Object.keys(prof[l]).length) delete prof[l]; };
  if (item === "fact") {
    const i = slot - 1;
    if (!prof.facts || !prof.facts[i]) return out;
    const f = prof.facts[i];
    out.push([`紙條 ${slot}（中文）`, `${f.label || ""}：${f.value || ""}`, DELETED]);
    prof.facts.splice(i, 1); tidy(prof, "facts");
    for (const l of ["en", "ja"]) {
      const t = prof[l]?.facts?.[i];
      if (!t) continue;
      out.push([`紙條 ${slot}（${LANGS[l]}）`, `${t.label || ""}：${t.value || ""}`, DELETED]);
      prof[l].facts.splice(i, 1); tidy(prof[l], "facts"); dropEmptyLang(l);
    }
  } else if (item === "quote" || item === "story") {
    const t = lang === "zh" ? prof : prof[lang];
    if (!t || t[item] == null) return out;
    out.push([`${item === "quote" ? "成員的話" : "故事背景"}（${LANGS[lang]}）`, t[item], DELETED]);
    delete t[item];
    if (lang !== "zh") dropEmptyLang(lang);
  } else if (item === "social") {
    const s = (prof.social || []).find((x) => x.platform === platform);
    if (!s) return out;
    out.push([`${platform} 社群連結`, s.url || s.handle, DELETED]);
    prof.social = prof.social.filter((x) => x !== s); tidy(prof, "social");
  } else if (item === "credit") {
    if (prof.credit == null) return out;
    out.push(["作品署名", prof.credit, DELETED]);
    delete prof.credit;
  }
  return out;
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
  const socials = (prof.social || []).map((s) => `・${s.platform}：${s.url || "（未填，不顯示）"}`);
  return [
    `**${prof.name || ""}**　${prof.enName || ""}　署名：${prof.credit || prof.name || ""}`,
    `**成員的話**（${LANGS[lang]}）\n${show(t.quote)}`,
    `**資料紙條**（${LANGS[lang]}）\n${facts.join("\n") || "（沒有）"}`,
    `**故事背景**（${LANGS[lang]}）\n${show(t.story)}`,
    `**社群連結**\n${socials.join("\n") || "（沒有）"}`,
    `**圖片**\n・頭像：${prof.avatar ? "已用機器人換過" : "網站原本的圖"}\n・全身照：${prof.fullBody ? "已用機器人換過" : "網站原本的圖"}`,
  ].join("\n\n");
}

module.exports = { LANGS, show, edits: { name, quote, story, fact, social, remove, image }, summary };
