/* 圖片轉檔：任何常見格式（GIF、PNG、JPG、WebP…）都轉成網站用的 webp
   頭像：600×800 裁切置中，動圖保留動畫；全身照：寬 900、高最多 1500，保留透明背景；作品圖：不裁切，長邊最多 1600 */
const sharp = require("sharp");

const SPECS = {
  avatar: { label: "頭像", width: 600, height: 800, fit: "cover" },
  fullBody: { label: "全身照", width: 900, height: 1500, fit: "inside" },
  work: { label: "作品圖", width: 1600, height: 1600, fit: "inside" },   // 作品圖：不裁切，長邊最多 1600
};

async function convert(input, kind) {
  const spec = SPECS[kind];
  const meta = await sharp(input, { animated: true }).metadata();
  const frames = meta.pages || 1;
  const out = await sharp(input, { animated: true, limitInputPixels: 1e8 })
    .rotate()   // 手機照片照 EXIF 轉正
    .resize({ width: spec.width, height: spec.height, fit: spec.fit, withoutEnlargement: spec.fit === "inside" })
    .webp({ quality: frames > 1 ? 70 : 82, effort: 4 })
    .toBuffer();
  const info = await sharp(out, { animated: true }).metadata();
  return { buffer: out, width: info.width, height: info.pageHeight || info.height, frames, format: meta.format };
}

module.exports = { SPECS, convert };
