/* 1987 Team 網站資料機器人
   - 只在 .env 指定的那一個 Discord 群組運作，被拉進別的群組會自動離開
   - 成員只能改自己的資料（.env 的 MEMBER_MAP 把 Discord 帳號對到網站成員）
   - 每個修改都先給本人看「改前／改後」，按「確認推上網站」才會寫進 GitHub，網站約 1～2 分鐘後更新 */
require("dotenv").config();
const {
  Client, GatewayIntentBits, Events, SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder, MessageFlags,
} = require("discord.js");
const { readProfiles, writeProfiles } = require("./github");
const { format } = require("./format");
const { LANGS, show, edits, summary } = require("./edits");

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
const lang = (o) => o.setName("lang").setDescription("語言（不填就是中文）")
  .addChoices({ name: "中文", value: "zh" }, { name: "English", value: "en" }, { name: "日本語", value: "ja" });
const command = new SlashCommandBuilder()
  .setName("profile").setDescription("修改自己在 1987 Team 網站上的成員資料")
  .addSubcommand((s) => s.setName("show").setDescription("看自己目前的資料").addStringOption(lang))
  .addSubcommand((s) => s.setName("name").setDescription("改名字")
    .addStringOption((o) => o.setName("name").setDescription("中文名"))
    .addStringOption((o) => o.setName("en_name").setDescription("英文名"))
    .addStringOption((o) => o.setName("credit").setDescription("作品上的署名簡稱")))
  .addSubcommand((s) => s.setName("quote").setDescription("改成員的話")
    .addStringOption((o) => o.setName("text").setDescription("內容").setRequired(true).setMaxLength(300))
    .addStringOption(lang))
  .addSubcommand((s) => s.setName("story").setDescription("改故事背景（會跳出輸入框，空一行就是新段落）").addStringOption(lang))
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
    .addStringOption((o) => o.setName("handle").setDescription("帳號名稱（滑鼠移到圖示上會顯示）")));

/* ---------- 等待確認的修改 ---------- */
const pending = new Map();   // id → { userId, memberId, kind, args, preview }
const newId = () => Math.random().toString(36).slice(2, 10);
setInterval(() => { const t = Date.now(); for (const [k, v] of pending) if (t - v.at > 15 * 60e3) pending.delete(k); }, 60e3);

const clip = (s, n = 1000) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
async function askConfirm(interaction, memberId, kind, args) {
  const { data } = await readProfiles();
  const prof = structuredClone(data[memberId] || {});
  const rows = edits[kind](prof, args);
  if (!rows.length) return interaction.editReply({ content: "沒有要改的欄位，請至少填一項。" });
  const id = newId();
  pending.set(id, { userId: interaction.user.id, memberId, kind, args, at: Date.now() });
  const embed = new EmbedBuilder()
    .setTitle(`確認修改：${data[memberId]?.name || memberId}`)
    .setDescription("按「確認推上網站」才會真的修改，15 分鐘內有效。")
    .addFields(rows.flatMap(([label, before, after]) => [
      { name: `${label}｜改前`, value: clip(show(before)) },
      { name: `${label}｜改後`, value: clip(show(after)) },
    ]).slice(0, 24));
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ok:${id}`).setLabel("確認推上網站").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`no:${id}`).setLabel("取消").setStyle(ButtonStyle.Secondary),
  );
  return interaction.editReply({ embeds: [embed], components: [buttons] });
}

async function commit(p) {
  /* 用「按下確認當下」最新的檔案重新套一次修改，別人剛好也在改時不會互相蓋掉 */
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, sha } = await readProfiles();
    if (!data[p.memberId]) throw new Error(`profiles.json 裡找不到 ${p.memberId}`);
    edits[p.kind](data[p.memberId], p.args);
    try {
      return await writeProfiles(format(data), sha, `Bot: update ${p.memberId} ${p.kind}`);
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;   // 檔案剛好被別人改過：重讀再試
    }
  }
  throw new Error("檔案一直被同時修改，請稍後再試");
}

/* ---------- Discord ---------- */
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, async (c) => {
  for (const g of c.guilds.cache.values()) if (g.id !== GUILD_ID) { console.log(`離開非指定群組：${g.name}`); await g.leave(); }
  const guild = await c.guilds.fetch(GUILD_ID).catch(() => null);
  if (!guild) { console.error("機器人還沒加入 GUILD_ID 指定的群組，請先用邀請連結把它拉進去"); return; }
  await guild.commands.set([command.toJSON()]);   // 只註冊在這個群組
  console.log(`已上線：${c.user.tag}，群組「${guild.name}」，指令 /profile 已註冊`);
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
      if (!p) return it.update({ content: "這個確認已經過期或處理過了，請重新下指令。", embeds: [], components: [] });
      if (p.userId !== it.user.id) return it.reply({ content: "只有下指令的人可以確認。", ...EPHEMERAL });
      pending.delete(id);
      if (act === "no") return it.update({ content: "已取消，網站沒有被修改。", embeds: [], components: [] });
      await it.update({ content: "推送中…", embeds: [], components: [] });
      const url = await commit(p);
      console.log(`${it.user.tag} 更新 ${p.memberId} ${p.kind}`);
      return it.editReply({ content: `已推上網站，約 1～2 分鐘後生效：${SITE_URL}person.html?id=${p.memberId}\n提交紀錄：${url}` });
    }

    /* 故事背景輸入框送出 */
    if (it.isModalSubmit() && it.customId.startsWith("story:")) {
      const l = it.customId.split(":")[1];
      if (!memberId) return it.reply({ content: "你的帳號還沒綁定網站成員。", ...EPHEMERAL });
      await it.deferReply(EPHEMERAL);
      const paragraphs = it.fields.getTextInputValue("text").split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
      return askConfirm(it, memberId, "story", { lang: l, paragraphs });
    }

    if (!it.isChatInputCommand() || it.commandName !== "profile") return;
    if (!memberId) {
      return it.reply({ content: `你的 Discord 帳號還沒綁定網站成員，請管理者把你的使用者 ID（${it.user.id}）加進機器人的 MEMBER_MAP。`, ...EPHEMERAL });
    }
    const sub = it.options.getSubcommand();
    const l = it.options.getString("lang") || "zh";

    if (sub === "story") {   /* 跳出多行輸入框，預先填好目前內容 */
      const { data } = await readProfiles();
      const prof = data[memberId] || {};
      const cur = (l === "zh" ? prof.story : prof[l]?.story) || [];
      const modal = new ModalBuilder().setCustomId(`story:${l}`).setTitle(`故事背景（${LANGS[l]}）`).addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId("text").setLabel("空一行就是新段落").setStyle(TextInputStyle.Paragraph)
            .setMaxLength(4000).setRequired(true).setValue(cur.join("\n\n").slice(0, 4000) || "---"),
        ),
      );
      return it.showModal(modal);
    }

    await it.deferReply(EPHEMERAL);
    if (sub === "show") {
      const { data } = await readProfiles();
      return it.editReply({ content: clip(summary(data[memberId] || {}, l), 1950) });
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
    return askConfirm(it, memberId, sub, args);
  } catch (e) {
    console.error(e);
    const msg = { content: `出錯了：${e.message}`, embeds: [], components: [] };
    if (it.deferred || it.replied) it.editReply(msg).catch(() => {});
    else if (it.isRepliable()) it.reply({ ...msg, ...EPHEMERAL }).catch(() => {});
  }
});

client.login(DISCORD_TOKEN);
module.exports = { command };   // 給測試用
