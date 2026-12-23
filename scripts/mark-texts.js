// Make a page's text editable in /admin: inserts <!--E:key|Section|Label-->...<!--/E--> markers
// around every piece of visible text in src/<file>.njk. Already-marked files are skipped.
//   node scripts/mark-texts.js            (all pages listed below)
// After adding a NEW page: add it to PAGES here AND in scripts/build-texts.js, then run this.
const fs = require("fs"), path = require("path");
const { parse } = require("parse5");
const SRC = path.join(__dirname, "..", "src");
const PAGES = [["index", "home"], ["catering", "catering"], ["bento-menu", "bento"], ["bungkus", "bungkus"], ["vegetarian", "vegetarian"], ["contact", "contact"], ["festive", "festive"], ["cny", "cny"]];
const SKIP = new Set(["head", "script", "style", "svg", "nav", "noscript", "select", "option", "textarea", "title", "video", "iframe", "button"]);
const INLINE_OK = (n) => {
  if (n.nodeName === "#text" || n.nodeName === "#comment" || n.nodeName === "br") return true;
  const attrs = n.attrs || [];
  if (["b", "strong", "i", "em"].includes(n.nodeName)) return attrs.length === 0 && n.childNodes.every((c) => c.nodeName === "#text");
  if (n.nodeName === "span") return attrs.length === 1 && attrs[0].name === "class" && attrs[0].value === "em" && n.childNodes.every((c) => c.nodeName === "#text");
  return false;
};
const textOf = (n) => n.nodeName === "#text" ? n.value : (n.childNodes || []).map(textOf).join("");
const cls = (n) => ((n.attrs || []).find((a) => a.name === "class") || {}).value || "";
const clean = (s) => String(s).replace(/[|>]|--/g, " ").replace(/\s+/g, " ").trim();
const LABEL = { h1: "Main title", h2: "Title", h3: "Sub-title", h4: "Sub-title", p: "Paragraph", li: "List item", a: "Link / button", b: "Bold text", strong: "Bold text", dt: "Term", dd: "Description", label: "Form label", td: "Table cell", th: "Table header", blockquote: "Quote", cite: "Name", figcaption: "Caption" };
const NICE = { idx: "Section number", meta: "Small caption", n: "Point letter", "ticker-item": "Ticker item", "price-note": "Price note", tag: "Tag", kicker: "Kicker", "xm-tag": "Tag", "xm-price": "Price" };
function labelFor(n) {
  const c = cls(n).split(/\s+/)[0];
  if (c === "label") return "Small label";
  if (c === "em") return "Accent text";
  if (NICE[c]) return NICE[c];
  return (LABEL[n.nodeName] || "Text") + (c && !LABEL[n.nodeName] ? " (" + c + ")" : "");
}

// shared (top bar / footer) keys: reuse the ones already in marked files so all pages share them
const sharedKeys = new Map(); let sharedN = 0;
const pageMax = {};
for (const [file, page] of PAGES) {
  const fp = path.join(SRC, file + ".njk");
  if (!fs.existsSync(fp)) continue;
  const s = fs.readFileSync(fp, "utf8");
  for (const m of s.matchAll(/<!--E:([\w.-]+)\|([^|]*)\|[^>]*?-->([\s\S]*?)<!--\/E-->/g)) {
    const [, k, sec, html] = m;
    if (k.startsWith("all.")) { sharedKeys.set(sec + "|" + clean(html), k); sharedN = Math.max(sharedN, +k.split(".")[1]); }
    else { const [p, n] = k.split("."); pageMax[p] = Math.max(pageMax[p] || 0, +n); }
  }
}

for (const [file, page] of PAGES) {
  const fp = path.join(SRC, file + ".njk");
  if (!fs.existsSync(fp)) continue;
  const src = fs.readFileSync(fp, "utf8");
  if (src.includes("<!--E:")) continue;
  const doc = parse(src, { sourceCodeLocationInfo: true });
  const body = doc.childNodes.find((n) => n.nodeName === "html").childNodes.find((n) => n.nodeName === "body");
  const inserts = [];
  const pageKeys = new Map(); let n = pageMax[page] || 0;
  let lastComment = "";
  for (const top of body.childNodes) {
    if (top.nodeName === "#comment") { const m = top.data.match(/=+\s*(.+?)\s*=+/); if (m) lastComment = m[1]; continue; }
    if (!top.tagName) continue;
    const shared = top.nodeName === "footer" || cls(top) === "utility";
    let sec = shared ? (top.nodeName === "footer" ? "Footer (all pages)" : "Top bar (all pages)") : "";
    if (!sec && (top.nodeName === "header" || /hero/.test(cls(top)))) sec = "Hero (top of page)";
    if (!sec && cls(top) === "ticker") sec = "Ticker (scrolling strip)";
    if (!sec) {
      const find = (x, f) => { if (f(x)) return textOf(x); for (const c of x.childNodes || []) { const r = find(c, f); if (r) return r; } return ""; };
      const lab = find(top, (x) => cls(x).split(/\s+/).includes("label") && textOf(x).trim());
      const hd = find(top, (x) => /^h[1-3]$/.test(x.nodeName));
      sec = clean(lab) || clean(hd).slice(0, 40) || clean(lastComment) || cls(top) || top.nodeName;
    }
    sec = clean(sec.charAt(0).toUpperCase() + sec.slice(1));
    lastComment = "";
    const keyFor = (def) => {
      const id = sec + "|" + def;
      if (shared) { if (!sharedKeys.has(id)) sharedKeys.set(id, "all." + (++sharedN)); return sharedKeys.get(id); }
      if (!pageKeys.has(id)) pageKeys.set(id, page + "." + (++n)); return pageKeys.get(id);
    };
    (function walk(el) {
      if (!el.tagName || SKIP.has(el.nodeName) || cls(el).includes("nav")) return;
      const t = textOf(el);
      if (el.childNodes.every(INLINE_OK) && /[A-Za-z0-9]/.test(t) && !/\{|@@/.test(t) && el.sourceCodeLocation && el.sourceCodeLocation.endTag) {
        const L = el.sourceCodeLocation;
        const key = keyFor(clean(src.slice(L.startTag.endOffset, L.endTag.startOffset)));
        inserts.push([L.startTag.endOffset, `<!--E:${key}|${sec}|${labelFor(el)}-->`], [L.endTag.startOffset, "<!--/E-->"]);
        return;
      }
      for (const c of el.childNodes) {
        if (c.nodeName === "#text") {
          if (!/[A-Za-z0-9]/.test(c.value) || /\{|@@/.test(c.value) || !c.sourceCodeLocation) continue;
          const s = c.sourceCodeLocation.startOffset, raw = src.slice(s, c.sourceCodeLocation.endOffset);
          const lead = raw.length - raw.trimStart().length, trail = raw.length - raw.trimEnd().length;
          inserts.push([s + lead, `<!--E:${keyFor(clean(raw))}|${sec}|Text in ${labelFor(el)}-->`], [s + raw.length - trail, "<!--/E-->"]);
        } else walk(c);
      }
    })(top);
  }
  inserts.sort((a, b) => b[0] - a[0] || (a[1].startsWith("<!--/E") ? 1 : -1));
  let out = src;
  for (const [o, s] of inserts) out = out.slice(0, o) + s + out.slice(o);
  fs.writeFileSync(fp, out);
  console.log(file + ": " + inserts.length / 2 + " editable texts");
}
