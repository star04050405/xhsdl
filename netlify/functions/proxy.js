// 视频流中转：绕过 Referer 防盗链，流式回传给浏览器下载
const UA_PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

exports.handler = async (event) => {
  const url = event.queryStringParameters && event.queryStringParameters.url;
  const name = (event.queryStringParameters && event.queryStringParameters.name) || "xiaohongshu-video.mp4";
  const cors = { "Access-Control-Allow-Origin": "*" };
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors };
  if (!url || !/^https?:\/\/(sns-[a-z0-9-]+\.(xhscdn\.com|rednotecdn\.com)|v\.xhscdn\.com)/.test(url)) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: "bad_url" }) };
  }
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA_PHONE, "Referer": "https://www.xiaohongshu.com/" } });
    if (!r.ok) throw new Error("upstream:" + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    return {
      statusCode: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": r.headers.get("content-type") || "video/mp4",
        "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(name),
        "Cache-Control": "no-store",
      },
      body: buf.toString("base64"),
      isBase64Encoded: true,
    };
  } catch (e) {
    return { statusCode: 502, headers: cors, body: JSON.stringify({ error: "proxy_failed", msg: String(e.message || e) }) };
  }
};
