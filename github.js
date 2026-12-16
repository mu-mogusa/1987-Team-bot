/* 透過 GitHub API 讀寫網站 repo 裡的 profiles.json。
   不碰本機的 git 資料夾，所以在你電腦或樹莓派上跑都一樣。 */
const {
  GITHUB_TOKEN,
  GITHUB_REPO = "mu-mogusa/1987-Team",
  GITHUB_BRANCH = "main",
  PROFILES_PATH = "data/profiles.json",
  COMMIT_NAME = "mu-mogusa",
  COMMIT_EMAIL = "368495653+mu-mogusa@users.noreply.github.com",
} = process.env;

const path = PROFILES_PATH.split("/").map(encodeURIComponent).join("/");

async function api(method, url, body) {
  const r = await fetch("https://api.github.com" + url, {
    method,
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "1987-team-profile-bot",
    },
    body: body && JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(`GitHub ${r.status}：${j.message || "未知錯誤"}`);
    e.status = r.status;
    throw e;
  }
  return j;
}

/* 讀目前線上的 profiles.json，回傳 { data, sha } */
async function readProfiles() {
  const j = await api("GET", `/repos/${GITHUB_REPO}/contents/${path}?ref=${encodeURIComponent(GITHUB_BRANCH)}`);
  const text = Buffer.from(j.content, "base64").toString("utf8");
  return { data: JSON.parse(text), sha: j.sha };
}

/* 寫回並提交，回傳這次提交的網址 */
async function writeProfiles(text, sha, message) {
  const who = { name: COMMIT_NAME, email: COMMIT_EMAIL };
  const j = await api("PUT", `/repos/${GITHUB_REPO}/contents/${path}`, {
    message,
    content: Buffer.from(text, "utf8").toString("base64"),
    sha,
    branch: GITHUB_BRANCH,
    committer: who,
    author: who,
  });
  return j.commit && j.commit.html_url;
}

module.exports = { readProfiles, writeProfiles };
