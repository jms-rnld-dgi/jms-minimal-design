const ALLOWED_ORIGIN = "https://jms-rnld-dgi.github.io";
const ALLOWED_HOSTNAME = "jms-rnld-dgi.github.io";
const FORM_SUBMIT_ENDPOINT = "https://formsubmit.co/ajax/jamesrdaguio@gmail.com";
const MAX_BODY_BYTES = 12_000;

async function readLimitedBody(request) {
  if (!request.body) return { tooLarge: false, text: "" };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        return { tooLarge: true, text: "" };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { tooLarge: false, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
}


function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(origin) }
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);
    if (url.pathname !== "/api/contact") return json({ success: false, message: "Not found." }, 404, origin);
    if (origin !== ALLOWED_ORIGIN) return json({ success: false, message: "Origin not allowed." }, 403, origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") return json({ success: false, message: "Method not allowed." }, 405, origin);
    if (!request.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
      return json({ success: false, message: "JSON content is required." }, 415, origin);
    }
    const contentLength = request.headers.get("Content-Length");
    if (contentLength !== null) {
      const declaredLength = Number(contentLength);
      if (!Number.isFinite(declaredLength) || declaredLength < 0) {
        return json({ success: false, message: "Invalid content length." }, 400, origin);
      }
      if (declaredLength > MAX_BODY_BYTES) {
        return json({ success: false, message: "Request is too large." }, 413, origin);
      }
    }
    if (!env.CONTACT_LIMITER || !env.TURNSTILE_SECRET_KEY) {
      return json({ success: false, message: "Contact service is not configured." }, 503, origin);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    let limit;
    try {
      limit = await env.CONTACT_LIMITER.limit({ key: ip });
    } catch {
      return json({ success: false, message: "Contact service is temporarily unavailable." }, 503, origin);
    }
    if (!limit.success) return json({ success: false, message: "Too many attempts. Please try again later." }, 429, origin);

    let data;
    try {
      const body = await readLimitedBody(request);
      if (body.tooLarge) {
        return json({ success: false, message: "Request is too large." }, 413, origin);
      }
      data = JSON.parse(body.text);
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid body");
    } catch {
      return json({ success: false, message: "Invalid request." }, 400, origin);
    }

    const name = typeof data.name === "string" ? data.name.trim() : "";
    const email = typeof data.email === "string" ? data.email.trim() : "";
    const message = typeof data.message === "string" ? data.message.trim() : "";
    const token = typeof data.token === "string" ? data.token : "";

    if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 254 || message.length < 5 || message.length > 5000 ||
        !token || token.length > 2048) {
      return json({ success: false, message: "Please check your details and try again." }, 400, origin);
    }

    const verify = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: env.TURNSTILE_SECRET_KEY,
        response: token,
        remoteip: ip
      })
    });

    if (!verify.ok) return json({ success: false, message: "Security verification is temporarily unavailable." }, 502, origin);
    const verification = await verify.json();
    if (!verification.success || verification.hostname !== ALLOWED_HOSTNAME) {
      return json({ success: false, message: "Security check failed. Please try again." }, 403, origin);
    }

    const delivery = await fetch(FORM_SUBMIT_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        name,
        email,
        message,
        _subject: "New portfolio message — James Ronald Daguio",
        _template: "table"
      })
    });

    let deliveryResult = {};
    try { deliveryResult = await delivery.json(); } catch {}
    if (!delivery.ok || (deliveryResult.success !== true && deliveryResult.success !== "true")) {
      return json({ success: false, message: "Your message could not be delivered. Please email jamesrdaguio@gmail.com directly." }, 502, origin);
    }

    return json({ success: true }, 200, origin);
  }
};
