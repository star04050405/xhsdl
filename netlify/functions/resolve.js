// 小红书口令解析：短链展开→页面抓取→视频/图片提取
const UA_PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function extractUrl(text) {
  if (!text) return null;
  const m = text.match(/https?:\/\/(xhslink\.com|www\.xiaohongshu\.com|xiaohongshu\.com)[^\s"'）)）】]+/);
  return m ? m[0] : null;
}

async function expandShort(url) {
  const r = await fetch(url, { method: "GET", redirect: "manual", headers: { "User-Agent": UA_PHONE } });
  const loc = r.headers.get("location");
  if (loc) return loc;
  if (r.status === 200) return url; // 已经是直链
  throw new Error("short_link_expand_failed:" + r.status);
}

function decodeHtmlEntities(s) {
  return s.replace(/&amp;/g, "&").replace(/&#x2F;/g, "/").replace(/&quot;/g, '"').replace(/\\u002F/g, "/");
}

async function fetchPage(noteUrl) {
  let last = "";
  for (let i = 0; i < 3; i++) {
    const r = await fetch(noteUrl, {
      headers: {
        "User-Agent": UA_PHONE,
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "zh-CN,zh;q=0.9",
        "Cache-Control": "no-cache",
      },
    });
    if (!r.ok) throw new Error("page_fetch_failed:" + r.status);
    last = await r.text();
    const useful = last.includes("imageList") || last.includes("masterUrl") || last.includes("og:image");
    if (useful) return last;
    if (i < 2) await new Promise(res => setTimeout(res, 700 + i * 500));
  }
  return last;
}

function parsePage(html) {
  const out = { title: "", cover: "", video: null, images: [], type: "unknown" };
  // SSR 里 URL 斜杠被转义成 /（6 个字面字符），先全局还原成真斜杠，正则才能命中
  html = html.replace(/\\u002F/g, "/");
  // 标题
  const tm = html.match(/<meta[^>]+(?:name|property)="(?:og:title|description)"[^>]+content="([^"]{2,80})"/);
  if (tm) out.title = decodeHtmlEntities(tm[1]).replace(/\s*-?\s*小红书$/, "");
  if (!out.title) {
    const t2 = html.match(/"title":\s*"([^"]{2,60})"/);
    if (t2) out.title = decodeHtmlEntities(t2[1]);
  }
  // 视频流：SSR __INITIAL_STATE__ 里的 masterUrl（视频笔记标准结构）
  const vm = html.match(/"masterUrl":"(https?:\/\/[^"]+)"|<meta[^>]+property="og:video[^"]*"[^>]+content="(https?:\/\/[^"]+)"/);
  if (vm) { out.video = decodeHtmlEntities(vm[1] || vm[2]); out.type = "video"; }
  // 视频 URL 也会出现在转义的 window 数据里（\u002F）
  if (!out.video) {
    const vm2 = html.match(/sns-video[^"\\]{10,160}/);
    if (vm2 && vm2[0].startsWith("http")) { out.video = decodeHtmlEntities(vm2[0]); out.type = "video"; }
  }
  // 封面
  const cm = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/) ||
             html.match(/"imageList":\[{"url":"([^"]+)"/);
  if (cm) out.cover = decodeHtmlEntities(cm[1]);
  // 图文：imageList 的图片（取全量）
  const imgs = html.match(/"imageList":\[[\s\S]{0,6000}?\]/);
  if (imgs) {
    const urls = imgs[0].match(/"url":"(https?:\/\/[^"]+)"/g) || [];
    urls.forEach(u => {
      const uu = decodeHtmlEntities(u.replace(/"url":"/, "").replace(/"$/, ""));
      if (uu && out.images.indexOf(uu) < 0 && out.images.length < 18) out.images.push(uu);
    });
  }
  if (!out.video && out.images.length) out.type = "images";
  if (out.video && !out.cover) out.cover = out.video.replace(/\.mp4.*/, ".jpg");
  if (!out.cover && out.images.length) out.cover = out.images[0];
  return out;
}

exports.handler = async (event) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST,GET,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors };
  let text = "";
  if (event.httpMethod === "POST") {
    try { text = JSON.parse(event.body || "{}").text || ""; } catch (e) { text = event.body || ""; }
  } else text = event.queryStringParameters && event.queryStringParameters.text || "";

  const url = extractUrl(text);
  if (!url) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: "no_url_found", msg: "没有在文本里找到小红书链接（xhslink.com 或 xiaohongshu.com）" }) };

  try {
    let noteUrl = url;
    if (/xhslink\.com/.test(url)) noteUrl = await expandShort(url);
    const html = await fetchPage(noteUrl);
    const info = parsePage(html);
    info.noteUrl = noteUrl;
    return { statusCode: 200, headers: cors, body: JSON.stringify(info) };
  } catch (e) {
    return { statusCode: 502, headers: cors, body: JSON.stringify({ error: "resolve_failed", msg: String(e.message || e) }) };
  }
};
