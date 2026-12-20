/* 透過 GitHub API 讀寫網站 repo 裡的 profiles.json、topics.json、categories.json。
   不碰本機的 git 資料夾，所以在你電腦或樹莓派上跑都一樣。 */
const {
  GITHUB_TOKEN,
  GITHUB_REPO = "mu-mogusa/1987-Team",
  GITHUB_BRANCH = "main",
  PROFILES_PATH = "data/profiles.json",
  TOPICS_PATH = "data/topics.json",
  CATEGORIES_PATH = "data/categories.json",
  COMMIT_NAME = "mu-mogusa",
  COMMIT_EMAIL = "368495653+mu-mogusa@users.noreply.github.com",
} = process.env;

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

const who = { name: COMMIT_NAME, email: COMMIT_EMAIL };
const enc = (p) => p.split("/").map(encodeURIComponent).join("/");

/* 讀目前線上的一個 JSON 檔，回傳 { data, sha } */
async function readJson(filePath) {
  const j = await api("GET", `/repos/${GITHUB_REPO}/contents/${enc(filePath)}?ref=${encodeURIComponent(GITHUB_BRANCH)}`);
  const text = Buffer.from(j.content, "base64").toString("utf8");
  return { data: JSON.parse(text), sha: j.sha };
}

/* 寫回並提交，回傳這次提交的網址 */
async function writeText(filePath, text, sha, message) {
  const j = await api("PUT", `/repos/${GITHUB_REPO}/contents/${enc(filePath)}`, {
    message,
    content: Buffer.from(text, "utf8").toString("base64"),
    sha,
    branch: GITHUB_BRANCH,
    committer: who,
    author: who,
  });
  return j.commit && j.commit.html_url;
}

/* 上傳一個新檔案（圖片），檔名每次都不同，所以不用 sha */
async function putFile(filePath, buffer, message) {
  await api("PUT", `/repos/${GITHUB_REPO}/contents/${enc(filePath)}`, {
    message, content: buffer.toString("base64"), branch: GITHUB_BRANCH, committer: who, author: who,
  });
}

/* 刪除一個檔案；檔案本來就不在也不算錯 */
async function deleteFile(filePath, message) {
  try {
    const j = await api("GET", `/repos/${GITHUB_REPO}/contents/${enc(filePath)}?ref=${encodeURIComponent(GITHUB_BRANCH)}`);
    await api("DELETE", `/repos/${GITHUB_REPO}/contents/${enc(filePath)}`, { message, sha: j.sha, branch: GITHUB_BRANCH, committer: who, author: who });
  } catch (e) {
    if (e.status !== 404) throw e;
  }
}

const readProfiles = () => readJson(PROFILES_PATH);
const writeProfiles = (text, sha, message) => writeText(PROFILES_PATH, text, sha, message);
const readTopics = () => readJson(TOPICS_PATH);
const writeTopics = (text, sha, message) => writeText(TOPICS_PATH, text, sha, message);
const readCategories = () => readJson(CATEGORIES_PATH);

module.exports = { readProfiles, writeProfiles, readTopics, writeTopics, readCategories, putFile, deleteFile };
