/* Serve static assets with CORS open, so owlbear.rodeo can fetch manifests */

/* /proxy?url=… — fetch a public statblock page server-side and return it with
   CORS open, so the encounter-handler extension can read sites (like
   heartofdaggers.com) that don't send CORS headers themselves. */
async function proxyFetch(request) {
  const target = new URL(request.url).searchParams.get("url");
  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    return new Response("Bad url parameter", { status: 400 });
  }
  const host = parsed.hostname;
  if (parsed.protocol !== "https:" || !host.includes(".") || /^(\d+\.){3}\d+$/.test(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    return new Response("Only public https URLs are allowed", { status: 400 });
  }
  const res = await fetch(parsed, {
    redirect: "follow",
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; owlbear-encounter-handler/1.0)",
      "Accept": "text/html,application/xhtml+xml",
    },
  });
  return new Response(res.body, {
    status: res.status,
    headers: {
      "Content-Type": res.headers.get("content-type") || "text/html",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }
    if (new URL(request.url).pathname === "/proxy") {
      try {
        return await proxyFetch(request);
      } catch {
        return new Response("Upstream fetch failed", { status: 502 });
      }
    }
    const res = await env.ASSETS.fetch(request);
    const headers = new Headers(res.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  },
};
