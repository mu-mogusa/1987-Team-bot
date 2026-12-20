/* 1987 Team 網站資料機器人
   - 只在 .env 指定的那一個 Discord 群組運作，被拉進別的群組會自動離開
   - 成員只能改自己的資料（.env 的 MEMBER_MAP 把 Discord 帳號對到網站成員）
   - 每個修改都先給本人看「改前／改後」，按「確認推上網站」才會寫進 GitHub，網站約 1～2 分鐘後更新 */
require("dotenv").config();
const {
  Client, GatewayIntentBits, Events, SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder, MessageFlags,
} = require("discord.js");
const { readProfiles, writeProfiles, readTopics, writeTopics, readCategories, putFile, deleteFile } = require("./github");
const { format, formatTopics } = require("./format");
const { LANGS, show, edits, summary, prune, isBlank } = require("./edits");
const { translateAll } = require("./translate");
const { SPECS, convert } = require("./image");
const UPLOAD_DIR = "images/member/uploads";   // 機器人上傳的圖放這裡；換新圖時舊的會自動刪掉
const WORK_UPLOAD_DIR = "images/topics/uploads";   // 新增作品時上傳的圖
const MAX_UPLOAD = 25 * 1024 * 1024;
const MAX_FACTS = 12;   // 紙條最多幾張（網站沒有限制，這裡只是避免打錯號碼）

const { DISCORD_TOKEN, GUILD_ID, MEMBER_MAP = "", SITE_URL = "https://mu-mogusa.github.io/1987-Team/" } = process.env;
for (const k of ["DISCORD_TOKEN", "GUILD_ID", "GITHUB_TOKEN"]) {
  if (!process.env[k]) { console.error(`.env 少了 ${k}，請參考 .env.example`); process.exit(1); }
}

/* MEMBER_MAP 格式：Discord 使用者ID:網站成員id，用逗號分隔，例如 123456789:momu,987654321:yeee */
const owners = Object.fromEntries(
  MEMBER_MAP.split(",").map((s) => s.trim()).filter(Boolean).map((s) => s.split(":").map((x) => x.trim())),
);
const PLATFORMS = ["youtube", "twitch", "discord", "facebook", "instagram", "threads", "x", "tiktok", "bluesky", "github", "pixiv", "plurk", "website", "email"];
const EPHEMERAL = { flags: MessageFlags.Ephemeral };   // 只有下指令的人看得到

/* ---------- 斜線指令 ---------- */
const lang = (o) => o.setName("lang").setDescription("不填＝改中文並自動翻成英日文；選了就只改那一種語言")
  .addChoices({ name: "中文", value: "zh" }, { name: "English", value: "en" }, { name: "日本語", value: "ja" });
const command = new SlashCommandBuilder()
  .setName("profile").setDescription("修改自己在 1987 Team 網站上的成員資料")
  .addSubcommand((s) => s.setName("show").setDescription("看自己目前的資料（只看不改）")
    .addStringOption((o) => o.setName("lang").setDescription("要看哪種語言（不填就是中文）")
      .addChoices({ name: "中文", value: "zh" }, { name: "English", value: "en" }, { name: "日本語", value: "ja" })))
  .addSubcommand((s) => s.setName("name").setDescription("改名字")
    .addStringOption((o) => o.setName("name").setDescription("中文名"))
    .addStringOption((o) => o.setName("en_name").setDescription("英文名"))
    .addStringOption((o) => o.setName("credit").setDescription("作品上的署名簡稱")))
  .addSubcommand((s) => s.setName("quote").setDescription("改成員的話")
    .addStringOption((o) => o.setName("text").setDescription("內容").setRequired(true).setMaxLength(300))
    .addStringOption(lang))
  .addSubcommand((s) => s.setName("story").setDescription("改故事背景（會跳出輸入框，換行就是新段落）").addStringOption(lang))
  .addSubcommand((s) => s.setName("fact").setDescription("改資料紙條")
    .addIntegerOption((o) => o.setName("slot").setDescription("第幾張紙條（由上往下）").setRequired(true).setMinValue(1).setMaxValue(MAX_FACTS))
    .addStringOption((o) => o.setName("label").setDescription("標籤，例如：綽號").setMaxLength(20))
    .addStringOption((o) => o.setName("value").setDescription("內容").setMaxLength(60))
    .addStringOption((o) => o.setName("icon").setDescription("花紋圖案：鍵盤符號（例如 @#）或圖示名稱（例如 moon）").setMaxLength(10))
    .addStringOption((o) => o.setName("pattern").setDescription("底紋")
      .addChoices({ name: "圓點 dots", value: "dots" }, { name: "網格 grid", value: "grid" }, { name: "虛線 dash", value: "dash" }))
    .addStringOption(lang))
  .addSubcommand((s) => s.setName("social").setDescription("改社群連結（網址填 none 就是清空，網站上不顯示）")
    .addStringOption((o) => o.setName("platform").setDescription("平台").setRequired(true)
      .addChoices(...PLATFORMS.map((p) => ({ name: p, value: p }))))
    .addStringOption((o) => o.setName("url").setDescription("網址"))
    .addStringOption((o) => o.setName("handle").setDescription("帳號名稱（滑鼠移到圖示上會顯示）")))
  .addSubcommand((s) => s.setName("delete").setDescription("刪除資料：不填語言＝中文、英文、日文一起刪（會先給你確認）")
    .addStringOption((o) => o.setName("item").setDescription("要刪什麼").setRequired(true).addChoices(
      { name: "資料紙條", value: "fact" }, { name: "成員的話", value: "quote" },
      { name: "故事背景", value: "story" }, { name: "社群連結", value: "social" }, { name: "作品署名", value: "credit" },
      { name: "頭像（改回網站原本的圖）", value: "avatar" }, { name: "全身照（改回網站原本的圖）", value: "fullBody" }))
    .addIntegerOption((o) => o.setName("slot").setDescription("刪紙條時：第幾張").setMinValue(1).setMaxValue(MAX_FACTS))
    .addStringOption((o) => o.setName("platform").setDescription("刪社群連結時：哪個平台")
      .addChoices(...PLATFORMS.map((p) => ({ name: p, value: p }))))
    .addStringOption((o) => o.setName("lang").setDescription("不填＝三種語言一起刪；選了就只刪那一種語言")
      .addChoices({ name: "中文", value: "zh" }, { name: "English", value: "en" }, { name: "日本語", value: "ja" })))
  .addSubcommand((s) => s.setName("image").setDescription("換頭像或全身照（GIF、PNG、JPG 都可以，會自動轉檔）")
    .addStringOption((o) => o.setName("kind").setDescription("要換哪張").setRequired(true).addChoices(
      { name: "頭像（600×800，動圖會保留動畫）", value: "avatar" }, { name: "全身照（寬 900，保留透明背景）", value: "fullBody" }))
    .addAttachmentOption((o) => o.setName("file").setDescription("圖片檔").setRequired(true)))
  .addSubcommand((s) => s.setName("move").setDescription("調整紙條或社群連結的順序（號碼可以先用 /profile show 看）")
    .addStringOption((o) => o.setName("item").setDescription("要排哪個").setRequired(true).addChoices(
      { name: "資料紙條（英日文翻譯會一起移）", value: "fact" }, { name: "社群連結", value: "social" }))
    .addIntegerOption((o) => o.setName("from").setDescription("把第幾個").setRequired(true).setMinValue(1).setMaxValue(20))
    .addIntegerOption((o) => o.setName("to").setDescription("移到第幾個").setRequired(true).setMinValue(1).setMaxValue(20)));

/* /work add：選分類、附圖片和連結 → 跳出輸入框填標題、內文 → 確認後加進 data/topics.json
   /work edit：選自己的作品 → 可改分類、圖片、連結，並跳出已填好的輸入框改標題、內文
   /work delete：選自己的作品 → 確認後從 topics.json 拿掉 */
const pickWork = (o) => o.setName("work").setDescription("哪個作品（打字搜尋，只會列出自己的作品）").setRequired(true).setAutocomplete(true);
const pickMember = (name, desc) => (o) => o.setName(name).setDescription(desc).setAutocomplete(true);
const workCommand = new SlashCommandBuilder()
  .setName("work").setDescription("新增、修改、刪除自己在 1987 Team 網站上的作品")
  .addSubcommand((s) => s.setName("add").setDescription("新增作品：標題、內文可以直接填，或送出後在跳出的輸入框填（可分段）")
    .addStringOption((o) => o.setName("category").setDescription("分類").setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName("title").setDescription("標題（不填就在跳出的輸入框填）").setMaxLength(100))
    .addStringOption((o) => o.setName("text").setDescription("內文，只能一段；要分段就不要填，用跳出的輸入框").setMaxLength(1000))
    .addAttachmentOption((o) => o.setName("image").setDescription("作品圖（GIF、PNG、JPG、WebP，不會裁切）"))
    .addStringOption((o) => o.setName("link").setDescription("「前往查看」按鈕的網址（不填就不顯示按鈕）").setMaxLength(500))
    .addStringOption(pickMember("coauthor", "共同作者（打字搜尋成員）"))
    .addStringOption(pickMember("coauthor2", "第二位共同作者"))
    .addBooleanOption((o) => o.setName("translate_title").setDescription("標題也自動翻成英日文（預設不翻，作品名稱通常維持原文）")))
  .addSubcommand((s) => s.setName("edit").setDescription("修改作品（會跳出輸入框，已填好目前的標題和內文）")
    .addStringOption(pickWork)
    .addStringOption((o) => o.setName("category").setDescription("改分類").setAutocomplete(true))
    .addAttachmentOption((o) => o.setName("image").setDescription("換作品圖（不會裁切）"))
    .addBooleanOption((o) => o.setName("reset_image").setDescription("選 True：拿掉作品圖，改回網站的預設圖"))
    .addStringOption((o) => o.setName("link").setDescription("改連結；填 none 就是拿掉按鈕").setMaxLength(500))
    .addStringOption(pickMember("add_author", "加一位共同作者（只有第一作者能改作者）"))
    .addStringOption(pickMember("remove_author", "拿掉一位共同作者（只有第一作者能改作者）"))
    .addBooleanOption((o) => o.setName("translate_title").setDescription("標題也自動翻成英日文"))
    .addStringOption((o) => o.setName("lang").setDescription("不填＝改中文，內文有改就自動重新翻譯；選了就只改那一種語言的標題和內文")
      .addChoices({ name: "English", value: "en" }, { name: "日本語", value: "ja" })))
  .addSubcommand((s) => s.setName("delete").setDescription("刪除作品（只有第一作者能刪，會先給你確認）").addStringOption(pickWork))
  .addSubcommand((s) => s.setName("list").setDescription("列出自己的所有作品（只看不改）"));

/* 作品小工具：作者有自己才算自己的作品 */
const authorsOf = (w) => [].concat((w && w.author) || []);
const isMine = (w, memberId) => !!w && authorsOf(w).includes(memberId);
const isLead = (w, memberId) => !!w && authorsOf(w)[0] === memberId;   // 第一作者：只有他能刪、能改作者
const paras = (d) => (Array.isArray(d) ? d : [d || ""]).map((x) => String(x).trim()).filter((x) => !isBlank(x));
const toDesc = (ps) => (ps.length > 1 ? ps : ps[0] || "");

/* 作品的「代號」：選單的值是「同名的第幾個|標題前 95 字」，同名作品也分得開。
   沒照選單、自己打字的話，就當成標題、同名的第 1 個 */
const KEY_LEN = 95;
const titleKey = (w) => String(w.title || "").slice(0, KEY_LEN);
function workRefs(works) {
  const seen = {};
  return works.map((w) => { const t = titleKey(w); seen[t] = (seen[t] || 0) + 1; return { w, ref: `${seen[t]}|${t}` }; });
}
function parseRef(ref) {
  const m = /^(\d+)\|([\s\S]*)$/.exec(String(ref || ""));
  return m ? { n: Number(m[1]), t: m[2] } : { n: 1, t: String(ref || "").slice(0, KEY_LEN) };
}
/* 在整份作品清單裡找出這個代號指的那一筆，回傳 index（找不到是 -1） */
function findWorkIndex(list, memberId, ref) {
  const { n, t } = parseRef(ref);
  let k = 0;
  for (let i = 0; i < list.length; i++) {
    if (isMine(list[i], memberId) && list[i].title && titleKey(list[i]) === t && ++k === n) return i;
  }
  return -1;
}

/* topics.json 短暫快取：選單和跳輸入框都要在 3 秒內回應，不能每次都去 GitHub 讀。真正寫入前一定重讀最新的 */
let topicsCache = { at: 0, list: [] };
async function topics(maxAge = 60e3) {
  if (Date.now() - topicsCache.at > maxAge) {
    const { data } = await readTopics();
    topicsCache = { at: Date.now(), list: Array.isArray(data) ? data : [] };
  }
  return topicsCache.list;
}
async function myWorks(memberId, maxAge) {
  return (await topics(maxAge)).filter((w) => isMine(w, memberId) && w.title);
}

/* 成員清單（共同作者選單用）：讀 profiles.json，快取 5 分鐘 */
let memberCache = { at: 0, list: [] };
async function members() {
  if (Date.now() - memberCache.at > 5 * 60e3) {
    const { data } = await readProfiles();
    memberCache = { at: Date.now(), list: Object.entries(data).filter(([k]) => !k.startsWith("_")).map(([id, p]) => ({ id, name: p.name || id })) };
  }
  return memberCache.list;
}
const memberLabel = (m) => `${m.name}（${m.id}）`;

/* 分類清單：讀網站的 data/categories.json，快取 5 分鐘 */
let catCache = { at: 0, list: [] };
async function categories() {
  if (Date.now() - catCache.at > 5 * 60e3) {
    const { data } = await readCategories();
    catCache = { at: Date.now(), list: Array.isArray(data) ? data : [] };
  }
  return catCache.list;
}
const catLabel = (c) => `${c.name}（${(c.en && c.en.name) || c.id}）${c.home === false ? "・只放個人頁" : ""}`;

/* ---------- 等待確認的修改 ---------- */
const pending = new Map();   // id → { userId, memberId, kind, args, preview }
const drafts = new Map();    // /work add 跳出輸入框前先記下分類、圖片、連結：id → { userId, memberId, category, link, att, at }
const newId = () => Math.random().toString(36).slice(2, 10);
setInterval(() => { const t = Date.now(); for (const m of [pending, drafts]) for (const [k, v] of m) if (t - v.at > 15 * 60e3) m.delete(k); }, 60e3);

const clip = (s, n = 1000) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
/* image：換圖時轉好的 webp（還沒上傳），會附在確認訊息裡當預覽，按確認才傳上 GitHub */
async function askConfirm(interaction, memberId, kind, args, { image, note } = {}) {
  const { data } = await readProfiles();
  const prof = structuredClone(data[memberId] || {});
  const rows = edits[kind](prof, args);
  if (!rows.length) {
    const msg = kind === "remove" ? "找不到要刪的資料，可以先用 /profile show 看看目前有什麼。"
      : kind === "move" ? "沒有這個號碼，或位置沒有變。號碼可以先用 /profile show 看。" : "沒有要改的欄位，請至少填一項。";
    return interaction.editReply({ content: msg });
  }
  const id = newId();
  pending.set(id, { userId: interaction.user.id, memberId, kind, args, image, at: Date.now() });
  const embed = new EmbedBuilder()
    .setTitle(`確認${kind === "remove" ? "刪除" : "修改"}：${data[memberId]?.name || memberId}`)
    .setDescription(["按「確認推上網站」才會真的修改，15 分鐘內有效。", note].filter(Boolean).join("\n"))
    .addFields(rows.flatMap(([label, before, after]) => [
      { name: `${label}｜改前`, value: clip(show(before)) },
      { name: `${label}｜改後`, value: clip(show(after)) },
    ]).slice(0, 24));
  if (image) embed.setImage("attachment://preview.webp");
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ok:${id}`).setLabel(kind === "remove" ? "確認刪除" : "確認推上網站")
      .setStyle(kind === "remove" ? ButtonStyle.Danger : ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`no:${id}`).setLabel("取消").setStyle(ButtonStyle.Secondary),
  );
  const files = image ? [{ attachment: image, name: "preview.webp" }] : [];
  return interaction.editReply({ content: "", embeds: [embed], components: [buttons], files });
}

async function commit(p) {
  if (p.kind === "work") return commitWork(p);
  if (p.kind === "workEdit" || p.kind === "workDel") return commitWorkChange(p);
  /* 換圖：先把圖傳上去，profiles.json 指到新圖後，再把機器人之前傳的舊圖刪掉 */
  if (p.image) await putFile(p.args.path, p.image, `Bot: upload ${p.memberId} ${p.args.kind}`);
  /* 用「按下確認當下」最新的檔案重新套一次修改，別人剛好也在改時不會互相蓋掉 */
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, sha } = await readProfiles();
    if (!data[p.memberId]) throw new Error(`profiles.json 裡找不到 ${p.memberId}`);
    /* 換圖或「刪除頭像／全身照」時，記下舊圖，寫入成功後刪掉機器人之前傳的那張 */
    const imgKey = p.kind === "image" ? p.args.kind
      : p.kind === "remove" && (p.args.item === "avatar" || p.args.item === "fullBody") ? p.args.item : null;
    const old = imgKey ? data[p.memberId][imgKey] : null;
    edits[p.kind](data[p.memberId], p.args);
    prune(data[p.memberId]);
    let url;
    try {
      url = await writeProfiles(format(data), sha, `Bot: ${p.kind === "remove" ? "delete" : p.kind === "move" ? "reorder" : "update"} ${p.memberId} ${p.args.item || p.args.kind || p.kind}`);
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;   // 檔案剛好被別人改過：重讀再試
      continue;
    }
    if (old && old.startsWith(UPLOAD_DIR + "/") && old !== p.args.path) {
      await deleteFile(old, `Bot: remove old ${p.memberId} ${imgKey}`).catch((e) => console.error("刪舊圖失敗", e));
    }
    return url;
  }
  throw new Error("檔案一直被同時修改，請稍後再試");
}

/* 新增作品：先傳圖，再用「按下確認當下」最新的 topics.json 加在最後面 */
async function commitWork(p) {
  if (p.image) await putFile(p.work.image, p.image, `Bot: upload work image (${p.memberId})`);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, sha } = await readTopics();
    const list = Array.isArray(data) ? data : [];
    list.push(p.work);
    try {
      const url = await writeTopics(formatTopics(list), sha, `Bot: add work "${p.work.title}" (${p.memberId})`);
      topicsCache.at = 0;   // 下次選單重新讀
      return url;
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;   // 檔案剛好被別人改過：重讀再試
    }
  }
  throw new Error("檔案一直被同時修改，請稍後再試");
}

/* 把修改套到一筆作品上。lang：zh＝改中文（標題沒自訂翻譯的英日文跟著換、內文換成新翻譯）；en / ja＝只改那一種語言 */
function applyWorkEdit(w, c, lang) {
  const oldTitle = w.title;
  if (lang === "zh") {
    if (c.title != null) {
      w.title = c.title;
      for (const l of ["en", "ja"]) if (w[l] && (w[l].title == null || w[l].title === oldTitle)) w[l].title = c.title;
    }
    if (c.description != null) {
      w.description = c.description;
      if (c.tr) for (const l of ["en", "ja"]) { w[l] = w[l] || { title: w.title }; w[l].description = c.tr[l]; }
    }
  } else if (c.title != null || c.description != null) {
    w[lang] = w[lang] || {};
    if (c.title != null) w[lang].title = c.title;
    if (c.description != null) w[lang].description = c.description;
  }
  if (c.trTitle) for (const l of ["en", "ja"]) { w[l] = w[l] || {}; w[l].title = c.trTitle[l]; }
  if (c.category != null) w.category = c.category;
  if (c.link != null) w.link = c.link;
  if (c.image != null) w.image = c.image;
  if (c.addAuthor && !authorsOf(w).includes(c.addAuthor)) w.author = [...authorsOf(w), c.addAuthor];
  if (c.removeAuthor) w.author = authorsOf(w).filter((a, i) => i === 0 || a !== c.removeAuthor);   // 第一作者不能被拿掉
}

/* 修改／刪除作品：用「按下確認當下」最新的 topics.json 重新找到那筆再改；機器人傳的舊圖一起刪掉 */
async function commitWorkChange(p) {
  if (p.image) await putFile(p.changes.image, p.image, `Bot: upload work image (${p.memberId})`);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, sha } = await readTopics();
    const list = Array.isArray(data) ? data : [];
    const idx = findWorkIndex(list, p.memberId, p.ref);
    if (idx < 0) throw new Error("找不到這個作品，可能剛被改名或刪掉了，請重新下指令");
    if (p.kind === "workDel" && !isLead(list[idx], p.memberId)) throw new Error("只有第一作者可以刪除這個作品");
    if ((p.changes?.addAuthor || p.changes?.removeAuthor) && !isLead(list[idx], p.memberId)) throw new Error("只有第一作者可以改作者");
    const old = list[idx].image;
    if (p.kind === "workDel") list.splice(idx, 1);
    else applyWorkEdit(list[idx], p.changes, p.lang);
    let url;
    try {
      url = await writeTopics(formatTopics(list), sha, `Bot: ${p.kind === "workDel" ? "delete" : "update"} work "${p.match}" (${p.memberId})`);
      topicsCache.at = 0;
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;   // 檔案剛好被別人改過：重讀再試
      continue;
    }
    const replaced = p.kind === "workDel" || (p.changes && p.changes.image != null);
    if (replaced && old && old.startsWith(WORK_UPLOAD_DIR + "/") && old !== (p.changes && p.changes.image)) {
      await deleteFile(old, `Bot: remove old work image (${p.memberId})`).catch((e) => console.error("刪舊圖失敗", e));
    }
    return url;
  }
  throw new Error("檔案一直被同時修改，請稍後再試");
}

/* 修改／刪除作品的確認畫面：rows 是 [欄位, 改前, 改後] */
async function askWorkChangeConfirm(interaction, pend, title, rows, { image, imageUrl, note } = {}) {
  const id = newId();
  pending.set(id, { ...pend, userId: interaction.user.id, at: Date.now() });
  const del = pend.kind === "workDel";
  const embed = new EmbedBuilder()
    .setTitle(`${del ? "確認刪除作品" : "確認修改作品"}：${clip(title, 200)}`)
    .setDescription([`按「${del ? "確認刪除" : "確認推上網站"}」才會真的${del ? "刪除" : "修改"}，15 分鐘內有效。`, note].filter(Boolean).join("\n"))
    .addFields(rows.flatMap(([label, before, after]) => (del
      ? [{ name: label, value: clip(show(before)) || "（空白）" }]
      : [{ name: `${label}｜改前`, value: clip(show(before)) || "（空白）" }, { name: `${label}｜改後`, value: clip(show(after)) || "（空白）" }])).slice(0, 24));
  if (image) embed.setImage("attachment://preview.webp");
  else if (imageUrl) embed.setImage(imageUrl);
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ok:${id}`).setLabel(del ? "確認刪除" : "確認推上網站").setStyle(del ? ButtonStyle.Danger : ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`no:${id}`).setLabel("取消").setStyle(ButtonStyle.Secondary),
  );
  const files = image ? [{ attachment: image, name: "preview.webp" }] : [];
  return interaction.editReply({ content: "", embeds: [embed], components: [buttons], files });
}

/* 作品確認畫面：列出要新增的內容，附上轉好的圖 */
async function askWorkConfirm(interaction, memberId, work, cat, { image, note } = {}) {
  const id = newId();
  pending.set(id, { userId: interaction.user.id, memberId, kind: "work", work, image, at: Date.now() });
  const para = (d) => (Array.isArray(d) ? d.join("\n\n") : d || "");
  const fields = [
    { name: "分類", value: catLabel(cat) },
    { name: "標題", value: clip(work.title, 256) },
    { name: "內文（中文）", value: clip(para(work.description)) },
    { name: "連結", value: work.link || "（沒有，網站上不顯示按鈕）" },
    { name: "作者", value: work.author.join("、") },
  ];
  for (const l of ["en", "ja"]) if (work[l] && work[l].title && work[l].title !== work.title) fields.push({ name: `標題（${LANGS[l]}，自動翻譯）`, value: clip(work[l].title, 256) });
  for (const l of ["en", "ja"]) if (work[l] && work[l].description) fields.push({ name: `內文（${LANGS[l]}，自動翻譯）`, value: clip(para(work[l].description), 600) });
  const embed = new EmbedBuilder()
    .setTitle(`確認新增作品：${clip(work.title, 200)}`)
    .setDescription(["按「確認推上網站」才會真的新增，15 分鐘內有效。", note].filter(Boolean).join("\n"))
    .addFields(fields);
  if (image) embed.setImage("attachment://preview.webp");
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ok:${id}`).setLabel("確認推上網站").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`no:${id}`).setLabel("取消").setStyle(ButtonStyle.Secondary),
  );
  const files = image ? [{ attachment: image, name: "preview.webp" }] : [];
  return interaction.editReply({ content: "", embeds: [embed], components: [buttons], files });
}

/* 下載 Discord 附件並轉成網站用的 webp */
async function prepareImage(att, kind) {
  if (!att) throw new Error("沒有收到圖片檔");
  if (att.contentType && !att.contentType.startsWith("image/")) throw new Error("這不是圖片檔，請傳 GIF、PNG、JPG 或 WebP");
  if (att.size > MAX_UPLOAD) throw new Error("圖片太大了，請小於 25 MB");
  const r = await fetch(att.url);
  if (!r.ok) throw new Error(`下載圖片失敗（${r.status}）`);
  try {
    return await convert(Buffer.from(await r.arrayBuffer()), kind);
  } catch (e) {
    throw new Error("看不懂這個圖片檔，請換成 GIF、PNG、JPG 或 WebP");
  }
}

/* 沒指定語言時：把要改的中文翻成英文、日文。翻譯失敗就只改中文，不會卡住 */
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
async function autoTranslate(kind, args) {
  const ok = { note: "英文、日文是自動翻譯的，不滿意可以用 lang 指定語言再改。" };
  try {
    if (kind === "quote") {
      const r = await translateAll([args.text]);
      return { ...ok, tr: { en: r.en[0], ja: r.ja[0] } };
    }
    if (kind === "story") return { ...ok, tr: await translateAll(args.paragraphs) };
    if (kind === "fact") {
      const keys = ["label", "value"].filter((k) => args[k] != null);
      if (!keys.length) return {};
      const r = await translateAll(keys.map((k) => args[k]));
      const tr = {};
      for (const l of ["en", "ja"]) tr[l] = Object.fromEntries(keys.map((k, j) => [k, l === "en" && k === "label" ? cap(r[l][j]) : r[l][j]]));
      return { ...ok, tr };
    }
  } catch (e) {
    console.error("自動翻譯失敗", e);
    return { note: "⚠️ 自動翻譯失敗，這次只會改中文；英文、日文可以之後用 lang 指定語言自己改。" };
  }
  return {};
}

/* /work add 的後半段：檢查分類和共同作者、轉圖、翻譯，給本人確認（指令直接填標題內文、或輸入框送出都走這裡） */
async function finishAdd(it, d, title, paragraphs) {
  if (isBlank(title)) return it.editReply({ content: "標題是空的，請重新下 /work add。" });
  const cat = (await categories()).find((c) => c.id === d.category);
  if (!cat) return it.editReply({ content: "找不到這個分類，請重新下 /work add，從選單裡選。" });
  const ms = await members();
  const coauthors = [...new Set(d.coauthors || [])].filter((a) => a !== d.memberId);
  const unknown = coauthors.filter((a) => !ms.some((m) => m.id === a));
  if (unknown.length) return it.editReply({ content: `找不到成員「${unknown.join("、")}」，共同作者請從選單裡選。` });
  const notes = [];
  let image, imagePath = "";
  if (d.att) {
    await it.editReply({ content: "轉檔中，動圖可能要等十幾秒…" });
    const img = await prepareImage(d.att, "work");
    image = img.buffer;
    imagePath = `${WORK_UPLOAD_DIR}/${d.memberId}-${Date.now()}.webp`;
    notes.push(`圖片已轉成 ${img.width}×${img.height} 的 webp${img.frames > 1 ? `（${img.frames} 格動畫）` : ""}，${Math.round(img.buffer.length / 1024)} KB，沒有裁切。`);
  } else notes.push("沒有附圖片，網站會先顯示預設圖。");
  const work = {
    title,
    description: toDesc(paragraphs),
    image: imagePath,
    link: d.link,
    author: [d.memberId, ...coauthors],
    category: cat.id,
  };
  if (paragraphs.length || d.translateTitle) {   /* 內文自動翻成英日文；標題通常是作品名稱，預設不翻 */
    try {
      const tr = paragraphs.length ? await translateAll(paragraphs) : null;
      const tt = d.translateTitle ? await translateAll([title]) : null;
      for (const l of ["en", "ja"]) {
        work[l] = { title: tt ? tt[l][0] : title };
        if (tr) work[l].description = toDesc(tr[l]);
      }
      notes.push(`英文、日文是自動翻譯的${d.translateTitle ? "（含標題）" : "；標題維持原文"}，不滿意可以之後用 /work edit lang: 改。`);
    } catch (e) {
      console.error("自動翻譯失敗", e);
      notes.push("⚠️ 自動翻譯失敗，英文、日文版會顯示中文。");
    }
  }
  return askWorkConfirm(it, d.memberId, work, cat, { image, note: notes.join("\n") });
}

/* ---------- Discord ---------- */
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, async (c) => {
  for (const g of c.guilds.cache.values()) if (g.id !== GUILD_ID) { console.log(`離開非指定群組：${g.name}`); await g.leave(); }
  const guild = await c.guilds.fetch(GUILD_ID).catch(() => null);
  if (!guild) { console.error("機器人還沒加入 GUILD_ID 指定的群組，請先用邀請連結把它拉進去"); return; }
  await guild.commands.set([command.toJSON(), workCommand.toJSON()]);   // 只註冊在這個群組
  console.log(`已上線：${c.user.tag}，群組「${guild.name}」，指令 /profile、/work 已註冊`);
});
client.on(Events.GuildCreate, (g) => { if (g.id !== GUILD_ID) { console.log(`被拉進非指定群組，自動離開：${g.name}`); g.leave(); } });

client.on(Events.InteractionCreate, async (it) => {
  try {
    if (it.guildId !== GUILD_ID) return;
    const memberId = owners[it.user.id];

    /* 確認／取消按鈕 */
    if (it.isButton()) {
      const [act, id] = it.customId.split(":");
      const p = pending.get(id);
      if (!p) return it.update({ content: "這個確認已經過期或處理過了，請重新下指令。", embeds: [], components: [], attachments: [] });
      if (p.userId !== it.user.id) return it.reply({ content: "只有下指令的人可以確認。", ...EPHEMERAL });
      pending.delete(id);
      if (act === "no") return it.update({ content: "已取消，網站沒有被修改。", embeds: [], components: [], attachments: [] });
      await it.update({ content: "推送中…", embeds: [], components: [], attachments: [] });
      const url = await commit(p);
      console.log(`${it.user.tag} 更新 ${p.memberId} ${p.kind}`);
      return it.editReply({ content: `已推上網站，約 1～2 分鐘後生效：${SITE_URL}person.html?id=${p.memberId}\n提交紀錄：${url}` });
    }

    /* /work 的選單：作品（只列自己的）、分類（categories.json）、成員（共同作者），打字時即時篩選 */
    if (it.isAutocomplete() && it.commandName === "work") {
      const focused = it.options.getFocused(true);
      const q = String(focused.value || "").toLowerCase();
      if (focused.name === "work") {
        if (!memberId) return it.respond([]);
        const del = it.options.getSubcommand() === "delete";   // 刪除只列自己是第一作者的作品
        const refs = workRefs(await myWorks(memberId).catch(() => [])).filter(({ w }) => !del || isLead(w, memberId));
        const dup = (w) => refs.filter((r) => titleKey(r.w) === titleKey(w)).length > 1;
        return it.respond(refs.filter(({ w }) => !q || w.title.toLowerCase().includes(q)).slice(0, 25)
          .map(({ w, ref }) => ({ name: (dup(w) ? `${w.title.slice(0, 80)}（#${ref.split("|")[0]}，${w.category || "未分類"}）` : w.title).slice(0, 100), value: ref })));
      }
      if (["coauthor", "coauthor2", "add_author", "remove_author"].includes(focused.name)) {
        let list = await members().catch(() => []);
        if (focused.name === "remove_author") {
          const mine = memberId ? await myWorks(memberId).catch(() => []) : [];
          const w = mine[findWorkIndex(mine, memberId, it.options.getString("work"))];
          const others = w ? authorsOf(w).slice(1) : [];
          list = list.filter((m) => others.includes(m.id));
        } else list = list.filter((m) => m.id !== memberId);
        return it.respond(list.filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
          .slice(0, 25).map((m) => ({ name: memberLabel(m).slice(0, 100), value: m.id })));
      }
      const list = await categories().catch(() => []);
      return it.respond(list.filter((c) => !q || [c.id, c.name, c.en && c.en.name].some((x) => String(x || "").toLowerCase().includes(q)))
        .slice(0, 25).map((c) => ({ name: catLabel(c).slice(0, 100), value: c.id })));
    }

    /* /work edit 輸入框送出：比對改了什麼，給本人看改前／改後 */
    if (it.isModalSubmit() && it.customId.startsWith("wedit:")) {
      const key = it.customId.split(":")[1], d = drafts.get(key);
      if (!d || d.userId !== it.user.id) return it.reply({ content: "這個輸入框已經過期了，請重新下 /work edit。", ...EPHEMERAL });
      drafts.delete(key);
      await it.deferReply(EPHEMERAL);
      const all = await topics(0);   // 重讀最新的
      const idx = findWorkIndex(all, d.memberId, d.ref);
      if (idx < 0) return it.editReply({ content: "找不到這個作品，可能剛被改名或刪掉了。" });
      const w = all[idx], l = d.lang, cur = l === "zh" ? w : (w[l] || {});
      const newTitle = it.fields.getTextInputValue("title").trim();
      const ps = paras(it.fields.getTextInputValue("desc").split(/\n+/));
      if (isBlank(newTitle)) return it.editReply({ content: "標題不能是空的。想刪掉整個作品，請用 /work delete。" });
      const changes = {}, rows = [], notes = [];
      const label = l === "zh" ? "" : `（${LANGS[l]}）`;
      const oldTitle = cur.title || w.title, oldPs = paras(cur.description != null ? cur.description : (l === "zh" ? "" : w.description));
      if (newTitle !== oldTitle) { changes.title = newTitle; rows.push([`標題${label}`, oldTitle, newTitle]); }
      const wantTr = l === "zh" && (ps.join("\n") !== oldPs.join("\n") || d.translateTitle);
      if (ps.join("\n") !== oldPs.join("\n")) {
        changes.description = toDesc(ps);
        rows.push([`內文${label || "（中文）"}`, oldPs, ps]);
      }
      if (wantTr) {
        try {
          if (changes.description != null && ps.length) {
            const tr = await translateAll(ps);
            changes.tr = { en: toDesc(tr.en), ja: toDesc(tr.ja) };
            for (const x of ["en", "ja"]) rows.push([`內文（${LANGS[x]}，自動翻譯）`, paras(w[x] && w[x].description), tr[x]]);
            notes.push("中文內文有改，英文、日文已重新自動翻譯；不滿意可以用 /work edit lang: 再改。");
          }
          if (d.translateTitle) {
            const tt = await translateAll([newTitle]);
            changes.trTitle = { en: tt.en[0], ja: tt.ja[0] };
            for (const x of ["en", "ja"]) rows.push([`標題（${LANGS[x]}，自動翻譯）`, (w[x] && w[x].title) || w.title, tt[x][0]]);
          }
        } catch (e) {
          console.error("自動翻譯失敗", e);
          notes.push("⚠️ 自動翻譯失敗，這次英文、日文維持原樣。");
        }
      }
      if (d.category && d.category !== w.category) {
        const cats = await categories(), from = cats.find((c) => c.id === w.category), to = cats.find((c) => c.id === d.category);
        if (!to) return it.editReply({ content: "找不到這個分類，請重新下 /work edit，從選單裡選。" });
        changes.category = d.category; rows.push(["分類", from ? catLabel(from) : w.category || "（沒有）", catLabel(to)]);
      }
      if (d.link) {
        const nl = d.link.toLowerCase() === "none" ? "" : d.link;
        if (nl !== (w.link || "")) { changes.link = nl; rows.push(["連結", w.link || "（沒有）", nl || "（拿掉，網站上不顯示按鈕）"]); }
      }
      if (d.addAuthor || d.removeAuthor) {
        if (!isLead(w, d.memberId)) return it.editReply({ content: `只有第一作者（${authorsOf(w)[0]}）可以改作者。` });
        const ms = await members();
        if (d.addAuthor) {
          if (!ms.some((m) => m.id === d.addAuthor)) return it.editReply({ content: `找不到成員「${d.addAuthor}」，請從選單裡選。` });
          if (!authorsOf(w).includes(d.addAuthor)) changes.addAuthor = d.addAuthor;
        }
        if (d.removeAuthor) {
          if (d.removeAuthor === authorsOf(w)[0]) return it.editReply({ content: "第一作者不能被拿掉。" });
          if (authorsOf(w).includes(d.removeAuthor)) changes.removeAuthor = d.removeAuthor;
        }
        if (changes.addAuthor || changes.removeAuthor) {
          const after = authorsOf(w).filter((a) => a !== changes.removeAuthor).concat(changes.addAuthor && !authorsOf(w).includes(changes.addAuthor) ? [changes.addAuthor] : []);
          rows.push(["作者", authorsOf(w).join("、"), after.join("、")]);
        }
      }
      let image;
      if (d.resetImage) {
        if (w.image) {
          changes.image = "";
          rows.push(["作品圖", w.image, "（拿掉，改顯示網站的預設圖）"]);
          if (w.image.startsWith(WORK_UPLOAD_DIR + "/")) notes.push("機器人上傳的舊作品圖會一起刪掉。");
        }
      } else if (d.att) {
        await it.editReply({ content: "轉檔中，動圖可能要等十幾秒…" });
        const img = await prepareImage(d.att, "work");
        image = img.buffer;
        changes.image = `${WORK_UPLOAD_DIR}/${d.memberId}-${Date.now()}.webp`;
        rows.push(["作品圖", w.image || "（預設圖）", "新圖（見下方預覽）"]);
        notes.push(`新圖已轉成 ${img.width}×${img.height} 的 webp，${Math.round(img.buffer.length / 1024)} KB，沒有裁切。`);
      }
      if (!rows.length) return it.editReply({ content: "沒有任何變更，網站沒有被修改。" });
      return askWorkChangeConfirm(it, { memberId: d.memberId, kind: "workEdit", ref: d.ref, match: w.title, lang: l, changes, image }, w.title, rows, { image, note: notes.join("\n") });
    }

    /* /work add 輸入框送出 */
    if (it.isModalSubmit() && it.customId.startsWith("work:")) {
      const d = drafts.get(it.customId.split(":")[1]);
      if (!d || d.userId !== it.user.id) return it.reply({ content: "這個輸入框已經過期了，請重新下 /work add。", ...EPHEMERAL });
      drafts.delete(it.customId.split(":")[1]);
      await it.deferReply(EPHEMERAL);
      const paragraphs = it.fields.getTextInputValue("desc").split(/\n+/).map((x) => x.trim()).filter((x) => !isBlank(x));
      return finishAdd(it, d, it.fields.getTextInputValue("title").trim(), paragraphs);
    }

    /* /work：先檢查選項，再跳出輸入框（跳輸入框必須在 3 秒內、而且是第一個回應，所以這之前不去 GitHub 讀資料） */
    if (it.isChatInputCommand() && it.commandName === "work") {
      if (!memberId) return it.reply({ content: `你的 Discord 帳號還沒綁定網站成員，請管理者把你的使用者 ID（${it.user.id}）加進機器人的 MEMBER_MAP。`, ...EPHEMERAL });
      const wsub = it.options.getSubcommand();

      if (wsub === "list") {
        await it.deferReply(EPHEMERAL);
        const mine = await myWorks(memberId, 0);
        if (!mine.length) return it.editReply({ content: "你還沒有作品。用 /work add 新增第一個吧！" });
        const cats = await categories().catch(() => []);
        const lines = mine.map((w, i) => {
          const c = cats.find((x) => x.id === w.category);
          const tr = ["en", "ja"].filter((l) => w[l] && w[l].description).map((l) => LANGS[l]).join("、") || "沒有";
          return `${i + 1}. **${w.title}**\n　分類：${c ? c.name : w.category || "（沒有）"}｜作者：${authorsOf(w).join("、")}${isLead(w, memberId) ? "（你是第一作者）" : ""}\n　翻譯：${tr}｜圖：${w.image ? "有" : "預設圖"}｜連結：${w.link || "（沒有）"}`;
        });
        return it.editReply({ content: clip(`**你的作品（${mine.length} 個）**\n\n${lines.join("\n\n")}`, 1950) });
      }

      if (wsub === "delete") {
        await it.deferReply(EPHEMERAL);
        const all = await topics(0);
        const idx = findWorkIndex(all, memberId, it.options.getString("work"));
        if (idx < 0) return it.editReply({ content: "找不到這個作品，請從選單裡選自己的作品。" });
        const w = all[idx];
        if (!isLead(w, memberId)) return it.editReply({ content: `只有第一作者（${authorsOf(w)[0]}）可以刪除這個作品；你可以用 /work edit 修改內容。` });
        const cat = (await categories().catch(() => [])).find((c) => c.id === w.category);
        const rows = [["標題", w.title], ["分類", cat ? catLabel(cat) : w.category || "（沒有）"], ["內文", paras(w.description)], ["連結", w.link || "（沒有）"]];
        const imageUrl = w.image ? (/^https?:/i.test(w.image) ? w.image : SITE_URL + w.image) : null;
        const authors = authorsOf(w);
        const note = [authors.length > 1 ? `這是 ${authors.join("、")} 一起的作品，你是第一作者；刪掉後所有作者的頁面都不會再顯示。` : null,
          w.image && w.image.startsWith(WORK_UPLOAD_DIR + "/") ? "機器人上傳的作品圖會一起刪掉。" : null,
          "中文、英文、日文一起刪。"].filter(Boolean).join("\n");
        return askWorkChangeConfirm(it, { memberId, kind: "workDel", ref: it.options.getString("work"), match: w.title }, w.title, rows, { imageUrl, note });
      }

      const category = it.options.getString("category");
      const link = (it.options.getString("link") || "").trim();
      const att = it.options.getAttachment("image");
      const attInfo = att && { url: att.url, size: att.size, contentType: att.contentType };
      if (category && catCache.list.length && !catCache.list.some((c) => c.id === category)) return it.reply({ content: "請從選單裡選一個分類（打字後等選單跳出來再點）。", ...EPHEMERAL });
      if (att && att.contentType && !att.contentType.startsWith("image/")) return it.reply({ content: "作品圖要是圖片檔（GIF、PNG、JPG、WebP）。", ...EPHEMERAL });
      if (att && att.size > MAX_UPLOAD) return it.reply({ content: "圖片太大了，請小於 25 MB。", ...EPHEMERAL });

      if (wsub === "edit") {
        const l = it.options.getString("lang") || "zh";
        const resetImage = !!it.options.getBoolean("reset_image");
        if (link && link.toLowerCase() !== "none" && !/^https?:\/\/\S+$/i.test(link)) return it.reply({ content: "連結要是完整網址，開頭是 http:// 或 https://；想拿掉按鈕就填 none。", ...EPHEMERAL });
        if (resetImage && att) return it.reply({ content: "reset_image 和 image 只能選一個：要換新圖就附圖，要改回預設圖就選 reset_image。", ...EPHEMERAL });
        const ref = it.options.getString("work");
        const all = await topics();   // 選單剛讀過，通常直接用快取，來得及在 3 秒內跳出輸入框
        const idx = findWorkIndex(all, memberId, ref);
        if (idx < 0) return it.reply({ content: "找不到這個作品，請從選單裡選自己的作品。", ...EPHEMERAL });
        const w = all[idx], cur = l === "zh" ? w : (w[l] || {});
        const curTitle = cur.title || w.title;
        const curDesc = paras(cur.description != null ? cur.description : w.description).join("\n");   // 還沒有翻譯：先填中文，方便照著改
        const id = newId();
        drafts.set(id, {
          userId: it.user.id, memberId, ref, lang: l, category, link, att: attInfo, resetImage,
          addAuthor: it.options.getString("add_author"), removeAuthor: it.options.getString("remove_author"),
          translateTitle: l === "zh" && !!it.options.getBoolean("translate_title"), at: Date.now(),
        });
        const titleIn = new TextInputBuilder().setCustomId("title").setLabel(`標題${l === "zh" ? "" : `（${LANGS[l]}）`}`).setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true).setValue(curTitle.slice(0, 100));
        const descIn = new TextInputBuilder().setCustomId("desc").setLabel("內文（換行就是新段落）").setStyle(TextInputStyle.Paragraph).setMaxLength(4000).setRequired(false);
        if (curDesc) descIn.setValue(curDesc.slice(0, 4000));
        const modal = new ModalBuilder().setCustomId(`wedit:${id}`).setTitle(l === "zh" ? "修改作品（不想改的保持原樣）" : `修改作品的${LANGS[l]}版`).addComponents(
          new ActionRowBuilder().addComponents(titleIn), new ActionRowBuilder().addComponents(descIn),
        );
        return it.showModal(modal);
      }

      /* /work add */
      if (link && !/^https?:\/\/\S+$/i.test(link)) return it.reply({ content: "連結要是完整網址，開頭是 http:// 或 https://。", ...EPHEMERAL });
      const d = {
        userId: it.user.id, memberId, category, link, att: attInfo,
        coauthors: [it.options.getString("coauthor"), it.options.getString("coauthor2")].filter(Boolean),
        translateTitle: !!it.options.getBoolean("translate_title"), at: Date.now(),
      };
      const title = (it.options.getString("title") || "").trim();
      const text = (it.options.getString("text") || "").trim();
      if (title && text) {   // 標題、內文都直接填了：不用跳輸入框
        await it.deferReply(EPHEMERAL);
        return finishAdd(it, d, title, [text]);
      }
      const id = newId();
      drafts.set(id, d);
      const titleIn = new TextInputBuilder().setCustomId("title").setLabel("標題").setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true);
      if (title) titleIn.setValue(title);
      const descIn = new TextInputBuilder().setCustomId("desc").setLabel("內文（換行就是新段落）").setStyle(TextInputStyle.Paragraph).setMaxLength(4000).setRequired(false).setPlaceholder("介紹這個作品…");
      if (text) descIn.setValue(text);
      const modal = new ModalBuilder().setCustomId(`work:${id}`).setTitle("新增作品（內文會自動翻成英日文）").addComponents(
        new ActionRowBuilder().addComponents(titleIn), new ActionRowBuilder().addComponents(descIn),
      );
      return it.showModal(modal);
    }

    /* 故事背景輸入框送出 */
    if (it.isModalSubmit() && it.customId.startsWith("story:")) {
      const l = it.customId.split(":")[1];
      if (!memberId) return it.reply({ content: "你的帳號還沒綁定網站成員。", ...EPHEMERAL });
      await it.deferReply(EPHEMERAL);
      const paragraphs = it.fields.getTextInputValue("text").split(/\n+/).map((s) => s.trim()).filter((p) => !isBlank(p));
      if (!paragraphs.length) return it.editReply({ content: "故事背景是空的。想刪掉故事背景，請用 /profile delete item:故事背景。" });
      const args = { lang: l, paragraphs };
      const { tr, note } = l === "all" ? await autoTranslate("story", args) : {};
      return askConfirm(it, memberId, "story", { ...args, tr }, { note });
    }

    if (!it.isChatInputCommand() || it.commandName !== "profile") return;
    if (!memberId) {
      return it.reply({ content: `你的 Discord 帳號還沒綁定網站成員，請管理者把你的使用者 ID（${it.user.id}）加進機器人的 MEMBER_MAP。`, ...EPHEMERAL });
    }
    const sub = it.options.getSubcommand();
    const l = it.options.getString("lang") || "all";   // all = 沒填：改中文＋自動翻譯

    if (sub === "story") {   /* 跳出多行輸入框，預先填好目前內容 */
      const { data } = await readProfiles();
      const prof = data[memberId] || {};
      const cur = ((l === "zh" || l === "all" ? prof.story : prof[l]?.story) || []).filter((p) => !isBlank(p));
      const input = new TextInputBuilder().setCustomId("text").setLabel("換行就是新段落").setStyle(TextInputStyle.Paragraph)
        .setMaxLength(4000).setRequired(true).setPlaceholder("在這裡寫故事背景…");
      if (cur.length) input.setValue(cur.join("\n\n").slice(0, 4000));   // 已經有內容就先填好，沒有就留空
      const modal = new ModalBuilder().setCustomId(`story:${l}`).setTitle(l === "all" ? "故事背景（中文，會自動翻成英日文）" : `故事背景（${LANGS[l]}，只改這個語言）`).addComponents(
        new ActionRowBuilder().addComponents(input),
      );
      return it.showModal(modal);
    }

    await it.deferReply(EPHEMERAL);
    if (sub === "show") {
      const { data } = await readProfiles();
      return it.editReply({ content: clip(summary(data[memberId] || {}, l === "all" ? "zh" : l), 1950) });
    }
    if (sub === "delete") {
      const item = it.options.getString("item"), slot = it.options.getInteger("slot"), platform = it.options.getString("platform");
      if (item === "fact" && !slot) return it.editReply({ content: "刪紙條要填 slot（第幾張）。" });
      if (item === "social" && !platform) return it.editReply({ content: "刪社群連結要選 platform（哪個平台）。" });
      const note = item === "fact"
        ? (l === "en" || l === "ja" ? "只清掉這個語言的翻譯，網站會改顯示中文。" : "整張紙條拿掉，後面的往前補位，中文、英文、日文一起刪。")
        : (item === "quote" || item === "story") && l === "all" ? "中文、英文、日文一起刪。"
        : item === "avatar" || item === "fullBody" ? "網站會改回原本的圖；機器人之前上傳的圖檔會一起刪掉（跟語言無關）。" : null;
      return askConfirm(it, memberId, "remove", { item, slot, platform, lang: l }, { note });
    }
    if (sub === "move") {
      const item = it.options.getString("item");
      return askConfirm(it, memberId, "move", { item, from: it.options.getInteger("from"), to: it.options.getInteger("to") },
        { note: item === "fact" ? "英文、日文的紙條翻譯會跟著一起移。" : null });
    }
    if (sub === "image") {
      const kind = it.options.getString("kind");
      await it.editReply({ content: "轉檔中，動圖可能要等十幾秒…" });
      const img = await prepareImage(it.options.getAttachment("file"), kind);
      const path = `${UPLOAD_DIR}/${memberId}-${kind === "avatar" ? "avatar" : "full"}-${Date.now()}.webp`;
      const note = `已轉成 ${img.width}×${img.height} 的 webp${img.frames > 1 ? `（${img.frames} 格動畫）` : ""}，${Math.round(img.buffer.length / 1024)} KB。`;
      return askConfirm(it, memberId, "image", { kind, path, label: SPECS[kind].label }, { image: img.buffer, note });
    }
    const args = {
      name: { name: it.options.getString("name"), enName: it.options.getString("en_name"), credit: it.options.getString("credit") },
      quote: { lang: l, text: it.options.getString("text") },
      fact: {
        lang: l, slot: it.options.getInteger("slot"), label: it.options.getString("label"), value: it.options.getString("value"),
        icon: it.options.getString("icon"), pattern: it.options.getString("pattern"),
      },
      social: { platform: it.options.getString("platform"), url: it.options.getString("url"), handle: it.options.getString("handle") },
    }[sub];
    const { tr, note } = args.lang === "all" ? await autoTranslate(sub, args) : {};
    return askConfirm(it, memberId, sub, { ...args, tr }, { note });
  } catch (e) {
    console.error(e);
    const msg = { content: `出錯了：${e.message}`, embeds: [], components: [], attachments: [] };
    if (it.deferred || it.replied) it.editReply(msg).catch(() => {});
    else if (it.isRepliable()) it.reply({ ...msg, ...EPHEMERAL }).catch(() => {});
  }
});

if (require.main === module) client.login(DISCORD_TOKEN);   // 被測試程式 require 時不上線
module.exports = { client, command, workCommand, applyWorkEdit, workRefs, parseRef, findWorkIndex, isMine, isLead };   // 給測試用
