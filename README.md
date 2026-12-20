# 1987 Team 網站資料機器人

在 Discord 用 `/profile` 斜線指令修改網站的 `data/profiles.json`、用 `/work add` 新增作品到 `data/topics.json`，確認後直接推到 GitHub，網站約 1～2 分鐘後更新。

- 只在 `.env` 指定的那一個群組運作，被拉進別的群組會自動離開
- 成員只能改自己的資料（`MEMBER_MAP` 綁定）
- 每次修改都會先顯示「改前／改後」，按「確認推上網站」才會真的修改；這些訊息只有下指令的人看得到

## 指令

| 指令 | 用途 |
|---|---|
| `/profile show [lang]` | 看自己目前的資料 |
| `/profile name [name] [en_name] [credit]` | 改中文名、英文名、作品署名 |
| `/profile quote text [lang]` | 改成員的話 |
| `/profile story [lang]` | 改故事背景：跳出輸入框，已填好目前內容，換行就是新段落（空行會自動略過） |
| `/profile fact slot [label] [value] [icon] [pattern] [lang]` | 改第幾張資料紙條；icon、pattern 只要在中文設定一次 |
| `/profile social platform [url] [handle]` | 改社群連結；url 填 `none` 就是清空（網站上不顯示） |
| `/profile delete item [slot] [platform] [lang]` | 刪除紙條、成員的話、故事背景、社群連結、作品署名，或把頭像／全身照改回網站原本的圖（機器人上傳的舊圖檔會一起刪掉）；刪紙條時三種語言一起刪，後面的往前補位 |
| `/profile move item from to` | 調整資料紙條或社群連結的順序，例如把第 3 張紙條移到第 1 張；紙條的英日文翻譯會一起移。號碼可以先用 `/profile show` 看 |
| `/profile image kind file` | 換頭像或全身照：GIF、PNG、JPG、WebP 都可以，自動轉成網站用的 webp（頭像 600×800、動圖保留動畫；全身照寬 900、保留透明背景），確認前會先給你看轉好的圖 |
| `/work add category [title] [text] [image] [link] [coauthor] [coauthor2] [translate_title]` | 新增作品：選分類、附作品圖和連結。標題和內文可以直接填在指令裡（內文只能一段），沒填齊就會跳出輸入框填（換行就是新段落）。作者是自己，可以從選單加最多兩位共同作者；圖片不裁切，長邊縮到 1600 轉成 webp；內文自動翻成英日文，標題預設維持原文（`translate_title` 選 True 就一起翻） |
| `/work edit work [category] [image] [reset_image] [link] [add_author] [remove_author] [translate_title] [lang]` | 修改自己的作品：從選單選作品（同名的作品會標出分類分開列），可同時改分類、換圖或用 `reset_image` 改回預設圖、改連結（填 `none` 拿掉按鈕）、加減共同作者（只有第一作者能改作者，第一作者不能被拿掉），再跳出已填好目前標題和內文的輸入框。不填 `lang` 改中文，內文有改就自動重新翻譯英日文；選 English 或 日本語 就只改那一種語言，適合修正自動翻譯 |
| `/work list` | 列出自己的所有作品：分類、作者、有沒有翻譯、圖片和連結 |
| `/work delete work` | 刪除自己的作品（只有第一作者能刪）：中英日一起刪，機器人上傳的作品圖也一起刪掉；確認前會先顯示要刪的內容 |

`/work add` 的分類選單來自網站的 `data/categories.json`（有改的話 5 分鐘內會更新）。分類標了「只放個人頁」的作品（例如角色卡）不會出現在首頁。`/work edit`、`/work delete` 的作品選單只會列出作者裡有自己的作品；一起合作的作品，每位作者都能改，但只有第一作者（`author` 的第一位）能刪，刪除選單也只會列出自己是第一作者的作品。手動放進網站的作品圖（不在 `images/topics/uploads/` 裡）換圖或刪除時不會被刪掉。

`lang` **不填＝改中文，並自動翻成英文、日文**（Google 翻譯，免費、不用金鑰；翻譯失敗時只改中文）。選了中文、English 或 日本語，就**只改那一種語言**，適合修正自動翻譯。

刪除也一樣：不填 `lang` 三種語言一起刪；指定語言只刪那一種。刪紙條時，中文刪掉是整張拿掉（後面往前補位），只刪英文或日文是清掉翻譯、改顯示中文。

## 第一次設定

### 1. 建立 Discord 機器人
1. 到 https://discord.com/developers/applications → New Application，取個名字
2. 左邊 **Bot** → Reset Token → 複製，填進 `.env` 的 `DISCORD_TOKEN`
3. 左邊 **OAuth2 → URL Generator**：Scopes 勾 `bot`、`applications.commands`；Bot Permissions 不用勾
4. 用最下面產生的網址把機器人拉進你們的群組

### 2. 建立 GitHub token
1. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
2. Repository access 選 **Only select repositories** → 只選 `1987-Team`
3. Permissions → Repository permissions → **Contents: Read and write**（其他都不用）
4. 複製 token，填進 `.env` 的 `GITHUB_TOKEN`

### 3. 查 ID
Discord 設定 → 進階 → 開啟**開發者模式**，然後：
- 群組名稱按右鍵 → 複製伺服器 ID → `GUILD_ID`
- 成員頭像按右鍵 → 複製使用者 ID → 寫進 `MEMBER_MAP`，例如
  `MEMBER_MAP=111111111111111111:momu,222222222222222222:yeee`
  網站成員 id：`momu` 茂姆、`yeee` 亞音、`liwei` 阿委、`after` 後來、`mrmoon` 月亮先生

### 4. 執行
```
cp .env.example .env     # 填好裡面的值
npm install
npm start
```
看到「已上線…指令 /profile 已註冊」就可以在群組裡用了。

## 更新樹莓派上的程式

在電腦改好程式並推上 GitHub 之後，到樹莓派執行：
```
cd ~/Studio/1987-Team-bot && git pull && npm install && pm2 restart 1987-bot
```
`npm install` 會裝好新加的套件（例如轉圖片用的 sharp）。用 `pm2 logs 1987-bot` 確認有出現「已上線」。

## 搬到樹莓派

需要 Node.js 18 以上（`node -v` 檢查）。

1. 把整個資料夾（不含 `node_modules`）複製到樹莓派，`.env` 一起帶過去
2. 在資料夾裡 `npm install`
3. 讓它開機自動執行、當掉自動重開，可以用 pm2：
   ```
   sudo npm install -g pm2
   pm2 start index.js --name 1987-bot
   pm2 save
   pm2 startup      # 照它印出來的那行指令再執行一次
   ```
   看紀錄：`pm2 logs 1987-bot`；重開：`pm2 restart 1987-bot`

同一個 token 不要同時在電腦和樹莓派上跑，搬過去後把電腦上的關掉。

## 注意
- 機器人是直接改 GitHub 上的檔案，不經過你電腦上的網站資料夾。用機器人改過之後，要在網站資料夾先 `git pull` 再自己改 `profiles.json`，不然推上去時會衝突。
- 存檔時會照原本的排版整理 `profiles.json`，修改紀錄只會出現真正改到的幾行。
