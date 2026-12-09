import test from "node:test";
import assert from "node:assert/strict";
import worker from "./src-worker.js";

const ORIGIN = "https://jms-rnld-dgi.github.io";
const VALID_BODY = {
  name: "Alex Rivera",
  email: "alex@example.com",
  message: "Hello from the portfolio contact form.",
  token: "valid-turnstile-token"
};

function makeRequest({ path = "/api/contact", method = "POST", origin = ORIGIN, body = VALID_BODY, headers = {} } = {}) {
  const requestHeaders = new Headers({ Origin: origin, "Content-Type": "application/json", ...headers });
  return new Request(`https://worker.example${path}`, {
    method,
    headers: requestHeaders,
    body: ["GET", "HEAD", "OPTIONS"].includes(method)
      ? undefined
      : typeof body === "string" ? body : JSON.stringify(body)
  });
}

function makeEnv({ allowed = true } = {}) {
  return {
    TURNSTILE_SECRET_KEY: "test-secret",
    CONTACT_LIMITER: { limit: async () => ({ success: allowed }) }
  };
}

async function withFetch(mock, run) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mock;
  try { await run(); } finally { globalThis.fetch = originalFetch; }
}

test("rejects unapproved origins", async () => {
  const response = await worker.fetch(makeRequest({ origin: "https://evil.example" }), makeEnv());
  assert.equal(response.status, 403);
});

test("rejects unknown paths", async () => {
  const response = await worker.fetch(makeRequest({ path: "/other" }), makeEnv());
  assert.equal(response.status, 404);
});

test("enforces the body limit while streaming", async () => {
  const response = await worker.fetch(makeRequest({
    body: JSON.stringify({ ...VALID_BODY, message: "x".repeat(13_000) })
  }), makeEnv());
  assert.equal(response.status, 413);
});

test("rejects malformed JSON", async () => {
  const response = await worker.fetch(makeRequest({ body: "{" }), makeEnv());
  assert.equal(response.status, 400);
});

test("stops before external verification when rate limited", async () => {
  let called = false;
  await withFetch(async () => {
    called = true;
    return new Response("{}");
  }, async () => {
    const response = await worker.fetch(makeRequest(), makeEnv({ allowed: false }));
    assert.equal(response.status, 429);
    assert.equal(called, false);
  });
});

test("rejects Turnstile tokens verified for another hostname", async () => {
  await withFetch(async () => new Response(JSON.stringify({
    success: true, hostname: "attacker.example"
  })), async () => {
    const response = await worker.fetch(makeRequest(), makeEnv());
    assert.equal(response.status, 403);
  });
});

test("succeeds only after verification and email delivery succeed", async () => {
  let calls = 0;
  await withFetch(async (url) => {
    calls += 1;
    if (String(url).includes("siteverify")) {
      return new Response(JSON.stringify({ success: true, hostname: "jms-rnld-dgi.github.io" }));
    }
    return new Response(JSON.stringify({ success: "true" }));
  }, async () => {
    const response = await worker.fetch(makeRequest(), makeEnv());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true });
    assert.equal(calls, 2);
  });
});

test("does not report success when email delivery fails", async () => {
  await withFetch(async (url) => {
    if (String(url).includes("siteverify")) {
      return new Response(JSON.stringify({ success: true, hostname: "jms-rnld-dgi.github.io" }));
    }
    return new Response(JSON.stringify({ success: false }));
  }, async () => {
    const response = await worker.fetch(makeRequest(), makeEnv());
    assert.equal(response.status, 502);
  });
});
