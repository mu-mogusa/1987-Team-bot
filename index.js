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
    .addIntegerOption((o) => o.setName("slot").setDescription("第幾張紙條（由上往下）").setRequired(true).setMinValue(1).setMaxValue(6))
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
      { name: "故事背景", value: "story" }, { name: "社群連結", value: "social" }, { name: "作品署名", value: "credit" }))
    .addIntegerOption((o) => o.setName("slot").setDescription("刪紙條時：第幾張").setMinValue(1).setMaxValue(6))
    .addStringOption((o) => o.setName("platform").setDescription("刪社群連結時：哪個平台")
      .addChoices(...PLATFORMS.map((p) => ({ name: p, value: p }))))
    .addStringOption((o) => o.setName("lang").setDescription("不填＝三種語言一起刪；選了就只刪那一種語言")
      .addChoices({ name: "中文", value: "zh" }, { name: "English", value: "en" }, { name: "日本語", value: "ja" })))
  .addSubcommand((s) => s.setName("image").setDescription("換頭像或全身照（GIF、PNG、JPG 都可以，會自動轉檔）")
    .addStringOption((o) => o.setName("kind").setDescription("要換哪張").setRequired(true).addChoices(
      { name: "頭像（600×800，動圖會保留動畫）", value: "avatar" }, { name: "全身照（寬 900，保留透明背景）", value: "fullBody" }))
    .addAttachmentOption((o) => o.setName("file").setDescription("圖片檔").setRequired(true)));

/* /work add：選分類、附圖片和連結 → 跳出輸入框填標題、內文 → 確認後加進 data/topics.json
   /work edit：選自己的作品 → 可改分類、圖片、連結，並跳出已填好的輸入框改標題、內文
   /work delete：選自己的作品 → 確認後從 topics.json 拿掉 */
const pickWork = (o) => o.setName("work").setDescription("哪個作品（打字搜尋，只會列出自己的作品）").setRequired(true).setAutocomplete(true);
const workCommand = new SlashCommandBuilder()
  .setName("work").setDescription("新增、修改、刪除自己在 1987 Team 網站上的作品")
  .addSubcommand((s) => s.setName("add").setDescription("新增作品（會跳出輸入框填標題和內文）")
    .addStringOption((o) => o.setName("category").setDescription("分類").setRequired(true).setAutocomplete(true))
    .addAttachmentOption((o) => o.setName("image").setDescription("作品圖（GIF、PNG、JPG、WebP，不會裁切）"))
    .addStringOption((o) => o.setName("link").setDescription("「前往查看」按鈕的網址（不填就不顯示按鈕）").setMaxLength(500)))
  .addSubcommand((s) => s.setName("edit").setDescription("修改作品（會跳出輸入框，已填好目前的標題和內文）")
    .addStringOption(pickWork)
    .addStringOption((o) => o.setName("category").setDescription("改分類").setAutocomplete(true))
    .addAttachmentOption((o) => o.setName("image").setDescription("換作品圖（不會裁切）"))
    .addStringOption((o) => o.setName("link").setDescription("改連結；填 none 就是拿掉按鈕").setMaxLength(500))
    .addStringOption((o) => o.setName("lang").setDescription("不填＝改中文，內文有改就自動重新翻譯；選了就只改那一種語言的標題和內文")
      .addChoices({ name: "English", value: "en" }, { name: "日本語", value: "ja" })))
  .addSubcommand((s) => s.setName("delete").setDescription("刪除作品（只有第一作者能刪，會先給你確認）").addStringOption(pickWork));

/* 作品小工具：作者有自己才算自己的作品；作品用標題找（選單最多 100 字，超過的用開頭比對） */
const isMine = (w, memberId) => !!w && [].concat(w.author || []).includes(memberId);
const isLead = (w, memberId) => !!w && [].concat(w.author || [])[0] === memberId;   // 第一作者：只有他能刪
const sameTitle = (w, t) => w.title === t || (t.length === 100 && String(w.title || "").startsWith(t));
const paras = (d) => (Array.isArray(d) ? d : [d || ""]).map((x) => String(x).trim()).filter((x) => !isBlank(x));
const toDesc = (ps) => (ps.length > 1 ? ps : ps[0] || "");
async function myWorks(memberId) {
  const { data } = await readTopics();
  return (Array.isArray(data) ? data : []).filter((w) => isMine(w, memberId) && w.title);
}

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
    const msg = kind === "remove" ? "找不到要刪的資料，可以先用 /profile show 看看目前有什麼。" : "沒有要改的欄位，請至少填一項。";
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
    const old = p.kind === "image" ? data[p.memberId][p.args.kind] : null;
    edits[p.kind](data[p.memberId], p.args);
    prune(data[p.memberId]);
    let url;
    try {
      url = await writeProfiles(format(data), sha, `Bot: ${p.kind === "remove" ? "delete" : "update"} ${p.memberId} ${p.args.item || p.args.kind || p.kind}`);
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;   // 檔案剛好被別人改過：重讀再試
      continue;
    }
    if (old && old.startsWith(UPLOAD_DIR + "/") && old !== p.args.path) {
      await deleteFile(old, `Bot: remove old ${p.memberId} ${p.args.kind}`).catch((e) => console.error("刪舊圖失敗", e));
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
      return await writeTopics(formatTopics(list), sha, `Bot: add work "${p.work.title}" (${p.memberId})`);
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
  if (c.category != null) w.category = c.category;
  if (c.link != null) w.link = c.link;
  if (c.image != null) w.image = c.image;
}

/* 修改／刪除作品：用「按下確認當下」最新的 topics.json 重新找到那筆再改；機器人傳的舊圖一起刪掉 */
async function commitWorkChange(p) {
  if (p.image) await putFile(p.changes.image, p.image, `Bot: upload work image (${p.memberId})`);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, sha } = await readTopics();
    const list = Array.isArray(data) ? data : [];
    const idx = list.findIndex((w) => isMine(w, p.memberId) && sameTitle(w, p.match));
    if (idx < 0) throw new Error("找不到這個作品，可能剛被改名或刪掉了，請重新下指令");
    if (p.kind === "workDel" && !isLead(list[idx], p.memberId)) throw new Error("只有第一作者可以刪除這個作品");
    const old = list[idx].image;
    if (p.kind === "workDel") list.splice(idx, 1);
    else applyWorkEdit(list[idx], p.changes, p.lang);
    let url;
    try {
      url = await writeTopics(formatTopics(list), sha, `Bot: ${p.kind === "workDel" ? "delete" : "update"} work "${p.match}" (${p.memberId})`);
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
  for (const l of ["en", "ja"]) if (work[l]) fields.push({ name: `內文（${LANGS[l]}，自動翻譯）`, value: clip(para(work[l].description), 600) });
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

    /* /work 的選單：作品（只列自己的）、分類（categories.json），打字時即時篩選 */
    if (it.isAutocomplete() && it.commandName === "work") {
      const focused = it.options.getFocused(true);
      const q = String(focused.value || "").toLowerCase();
      if (focused.name === "work") {
        if (!memberId) return it.respond([]);
        const del = it.options.getSubcommand() === "delete";   // 刪除只列自己是第一作者的作品
        const list = (await myWorks(memberId).catch(() => [])).filter((w) => !del || isLead(w, memberId));
        return it.respond(list.filter((w) => !q || w.title.toLowerCase().includes(q)).slice(0, 25)
          .map((w) => ({ name: w.title.slice(0, 100), value: w.title.slice(0, 100) })));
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
      const hits = (await myWorks(d.memberId)).filter((w) => sameTitle(w, d.match));
      if (hits.length !== 1) return it.editReply({ content: hits.length ? "有兩個以上同名的作品，請直接改 data/topics.json。" : "找不到這個作品，可能剛被改名或刪掉了。" });
      const w = hits[0], l = d.lang, cur = l === "zh" ? w : (w[l] || {});
      const newTitle = it.fields.getTextInputValue("title").trim();
      const ps = paras(it.fields.getTextInputValue("desc").split(/\n+/));
      if (isBlank(newTitle)) return it.editReply({ content: "標題不能是空的。想刪掉整個作品，請用 /work delete。" });
      const changes = {}, rows = [], notes = [];
      const label = l === "zh" ? "" : `（${LANGS[l]}）`;
      const oldTitle = cur.title || w.title, oldPs = paras(cur.description != null ? cur.description : (l === "zh" ? "" : w.description));
      if (newTitle !== oldTitle) { changes.title = newTitle; rows.push([`標題${label}`, oldTitle, newTitle]); }
      if (ps.join("\n") !== oldPs.join("\n")) {
        changes.description = toDesc(ps);
        rows.push([`內文${label || "（中文）"}`, oldPs, ps]);
        if (l === "zh" && ps.length) {
          try {
            const tr = await translateAll(ps);
            changes.tr = { en: toDesc(tr.en), ja: toDesc(tr.ja) };
            for (const x of ["en", "ja"]) rows.push([`內文（${LANGS[x]}，自動翻譯）`, paras(w[x] && w[x].description), tr[x]]);
            notes.push("中文內文有改，英文、日文已重新自動翻譯；不滿意可以用 /work edit lang: 再改。");
          } catch (e) {
            console.error("自動翻譯失敗", e);
            notes.push("⚠️ 自動翻譯失敗，這次英文、日文內文維持原樣。");
          }
        }
      }
      if (d.category && d.category !== w.category) {
        const cats = await categories(), from = cats.find((c) => c.id === w.category), to = cats.find((c) => c.id === d.category);
        changes.category = d.category; rows.push(["分類", from ? catLabel(from) : w.category || "（沒有）", to ? catLabel(to) : d.category]);
      }
      if (d.link) {
        const nl = d.link.toLowerCase() === "none" ? "" : d.link;
        if (nl !== (w.link || "")) { changes.link = nl; rows.push(["連結", w.link || "（沒有）", nl || "（拿掉，網站上不顯示按鈕）"]); }
      }
      let image;
      if (d.att) {
        await it.editReply({ content: "轉檔中，動圖可能要等十幾秒…" });
        const img = await prepareImage(d.att, "work");
        image = img.buffer;
        changes.image = `${WORK_UPLOAD_DIR}/${d.memberId}-${Date.now()}.webp`;
        rows.push(["作品圖", w.image || "（預設圖）", "新圖（見下方預覽）"]);
        notes.push(`新圖已轉成 ${img.width}×${img.height} 的 webp，${Math.round(img.buffer.length / 1024)} KB，沒有裁切。`);
      }
      if (!rows.length) return it.editReply({ content: "沒有任何變更，網站沒有被修改。" });
      return askWorkChangeConfirm(it, { memberId: d.memberId, kind: "workEdit", match: w.title, lang: l, changes, image }, w.title, rows, { image, note: notes.join("\n") });
    }

    /* /work add 輸入框送出：轉圖、翻譯內文，給本人確認 */
    if (it.isModalSubmit() && it.customId.startsWith("work:")) {
      const d = drafts.get(it.customId.split(":")[1]);
      if (!d || d.userId !== it.user.id) return it.reply({ content: "這個輸入框已經過期了，請重新下 /work add。", ...EPHEMERAL });
      drafts.delete(it.customId.split(":")[1]);
      await it.deferReply(EPHEMERAL);
      const title = it.fields.getTextInputValue("title").trim();
      const paragraphs = it.fields.getTextInputValue("desc").split(/\n+/).map((x) => x.trim()).filter((x) => !isBlank(x));
      if (isBlank(title)) return it.editReply({ content: "標題是空的，請重新下 /work add。" });
      const cat = (await categories()).find((c) => c.id === d.category);
      if (!cat) return it.editReply({ content: "找不到這個分類，請重新下 /work add，從選單裡選。" });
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
        description: paragraphs.length > 1 ? paragraphs : paragraphs[0] || "",
        image: imagePath,
        link: d.link,
        author: [d.memberId],
        category: cat.id,
      };
      if (paragraphs.length) {   /* 內文自動翻成英日文；標題通常是作品名稱，不翻 */
        try {
          const tr = await translateAll(paragraphs);
          for (const l of ["en", "ja"]) work[l] = { title, description: tr[l].length > 1 ? tr[l] : tr[l][0] };
          notes.push("內文的英文、日文是自動翻譯的；標題維持原文。");
        } catch (e) {
          console.error("自動翻譯失敗", e);
          notes.push("⚠️ 自動翻譯失敗，英文、日文版會顯示中文。");
        }
      }
      return askWorkConfirm(it, d.memberId, work, cat, { image, note: notes.join("\n") });
    }

    /* /work：先檢查選項，再跳出輸入框（跳輸入框必須是第一個回應，所以圖片等送出後才轉檔） */
    if (it.isChatInputCommand() && it.commandName === "work") {
      if (!memberId) return it.reply({ content: `你的 Discord 帳號還沒綁定網站成員，請管理者把你的使用者 ID（${it.user.id}）加進機器人的 MEMBER_MAP。`, ...EPHEMERAL });
      const wsub = it.options.getSubcommand();

      if (wsub === "delete") {
        await it.deferReply(EPHEMERAL);
        const hits = (await myWorks(memberId)).filter((w) => sameTitle(w, it.options.getString("work")));
        if (hits.length !== 1) return it.editReply({ content: hits.length ? "有兩個以上同名的作品，請直接改 data/topics.json。" : "找不到這個作品，請從選單裡選自己的作品。" });
        if (!isLead(hits[0], memberId)) return it.editReply({ content: `只有第一作者（${[].concat(hits[0].author || [])[0]}）可以刪除這個作品；你可以用 /work edit 修改內容。` });
        const w = hits[0], cat = (await categories().catch(() => [])).find((c) => c.id === w.category);
        const rows = [["標題", w.title], ["分類", cat ? catLabel(cat) : w.category || "（沒有）"], ["內文", paras(w.description)], ["連結", w.link || "（沒有）"]];
        const imageUrl = w.image ? (/^https?:/i.test(w.image) ? w.image : SITE_URL + w.image) : null;
        const authors = [].concat(w.author || []);
        const note = [authors.length > 1 ? `這是 ${authors.join("、")} 一起的作品，你是第一作者；刪掉後所有作者的頁面都不會再顯示。` : null,
          w.image && w.image.startsWith(WORK_UPLOAD_DIR + "/") ? "機器人上傳的作品圖會一起刪掉。" : null,
          "中文、英文、日文一起刪。"].filter(Boolean).join("\n");
        return askWorkChangeConfirm(it, { memberId, kind: "workDel", match: w.title }, w.title, rows, { imageUrl, note });
      }

      if (wsub === "edit") {
        const category = it.options.getString("category");
        const link = (it.options.getString("link") || "").trim();
        const att = it.options.getAttachment("image");
        const l = it.options.getString("lang") || "zh";
        if (category && !(catCache.list.length ? catCache.list : await categories().catch(() => [])).some((c) => c.id === category)) return it.reply({ content: "請從選單裡選一個分類（打字後等選單跳出來再點）。", ...EPHEMERAL });
        if (link && link.toLowerCase() !== "none" && !/^https?:\/\/\S+$/i.test(link)) return it.reply({ content: "連結要是完整網址，開頭是 http:// 或 https://；想拿掉按鈕就填 none。", ...EPHEMERAL });
        if (att && att.contentType && !att.contentType.startsWith("image/")) return it.reply({ content: "作品圖要是圖片檔（GIF、PNG、JPG、WebP）。", ...EPHEMERAL });
        if (att && att.size > MAX_UPLOAD) return it.reply({ content: "圖片太大了，請小於 25 MB。", ...EPHEMERAL });
        const hits = (await myWorks(memberId)).filter((w) => sameTitle(w, it.options.getString("work")));
        if (hits.length !== 1) return it.reply({ content: hits.length ? "有兩個以上同名的作品，請直接改 data/topics.json。" : "找不到這個作品，請從選單裡選自己的作品。", ...EPHEMERAL });
        const w = hits[0], cur = l === "zh" ? w : (w[l] || {});
        const curTitle = cur.title || w.title;
        const curDesc = paras(cur.description != null ? cur.description : w.description).join("\n");   // 還沒有翻譯：先填中文，方便照著改
        const id = newId();
        drafts.set(id, { userId: it.user.id, memberId, match: w.title, lang: l, category, link, att: att && { url: att.url, size: att.size, contentType: att.contentType }, at: Date.now() });
        const titleIn = new TextInputBuilder().setCustomId("title").setLabel(`標題${l === "zh" ? "" : `（${LANGS[l]}）`}`).setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true).setValue(curTitle.slice(0, 100));
        const descIn = new TextInputBuilder().setCustomId("desc").setLabel("內文（換行就是新段落）").setStyle(TextInputStyle.Paragraph).setMaxLength(4000).setRequired(true);
        if (curDesc) descIn.setValue(curDesc.slice(0, 4000));
        const modal = new ModalBuilder().setCustomId(`wedit:${id}`).setTitle(l === "zh" ? "修改作品（不想改的保持原樣）" : `修改作品的${LANGS[l]}版`).addComponents(
          new ActionRowBuilder().addComponents(titleIn), new ActionRowBuilder().addComponents(descIn),
        );
        return it.showModal(modal);
      }

      const category = it.options.getString("category");
      const link = (it.options.getString("link") || "").trim();
      const att = it.options.getAttachment("image");
      const known = catCache.list.length ? catCache.list : await categories().catch(() => []);
      if (!known.some((c) => c.id === category)) return it.reply({ content: "請從選單裡選一個分類（打字後等選單跳出來再點）。", ...EPHEMERAL });
      if (link && !/^https?:\/\/\S+$/i.test(link)) return it.reply({ content: "連結要是完整網址，開頭是 http:// 或 https://。", ...EPHEMERAL });
      if (att && att.contentType && !att.contentType.startsWith("image/")) return it.reply({ content: "作品圖要是圖片檔（GIF、PNG、JPG、WebP）。", ...EPHEMERAL });
      if (att && att.size > MAX_UPLOAD) return it.reply({ content: "圖片太大了，請小於 25 MB。", ...EPHEMERAL });
      const id = newId();
      drafts.set(id, { userId: it.user.id, memberId, category, link, att: att && { url: att.url, size: att.size, contentType: att.contentType }, at: Date.now() });
      const modal = new ModalBuilder().setCustomId(`work:${id}`).setTitle("新增作品（內文會自動翻成英日文）").addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("title").setLabel("標題").setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("desc").setLabel("內文（換行就是新段落）").setStyle(TextInputStyle.Paragraph).setMaxLength(4000).setRequired(true).setPlaceholder("介紹這個作品…")),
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
        : (item === "quote" || item === "story") && l === "all" ? "中文、英文、日文一起刪。" : null;
      return askConfirm(it, memberId, "remove", { item, slot, platform, lang: l }, { note });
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

client.login(DISCORD_TOKEN);
module.exports = { command, workCommand, applyWorkEdit, sameTitle, isMine, isLead };   // 給測試用
