/* 把資料寫回 profiles.json 時，維持原本手寫的排版：
   陣列裡「只有文字、數字的小物件」（社群連結、資料紙條）擠成一行，其餘照一般縮排。
   這樣 GitHub 上看到的修改紀錄只會有真正改到的那幾行。 */
const isPlain = (v) => v && typeof v === "object" && !Array.isArray(v)
  && Object.values(v).every((x) => x === null || typeof x !== "object");

function fmt(v, ind, inArray) {
  const pad = "  ".repeat(ind), pad1 = "  ".repeat(ind + 1);
  if (Array.isArray(v)) {
    if (!v.length) return "[]";
    return "[\n" + v.map((x) => pad1 + fmt(x, ind + 1, true)).join(",\n") + "\n" + pad + "]";
  }
  if (v && typeof v === "object") {
    const keys = Object.keys(v);
    if (!keys.length) return "{}";
    if (inArray && isPlain(v)) return "{ " + keys.map((k) => JSON.stringify(k) + ": " + JSON.stringify(v[k])).join(", ") + " }";
    return "{\n" + keys.map((k) => pad1 + JSON.stringify(k) + ": " + fmt(v[k], ind + 1, false)).join(",\n") + "\n" + pad + "}";
  }
  return JSON.stringify(v);
}

/* topics.json：一般兩格縮排，只有短的純文字陣列（例如 author）擠成一行，跟手寫的一樣 */
const formatTopics = (data) => JSON.stringify(data, null, 2)
  .replace(/\[\n\s*("(?:[^"\\]|\\.)*"(?:,\n\s*"(?:[^"\\]|\\.)*")*)\n\s*\]/g, (m, inner) => {
    const one = "[" + inner.split(/,\n\s*/).join(", ") + "]";
    return one.length <= 60 ? one : m;
  }) + "\n";

module.exports = { format: (data) => fmt(data, 0, false) + "\n", formatTopics };
