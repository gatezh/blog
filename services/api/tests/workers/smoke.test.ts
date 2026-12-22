import { exports } from "cloudflare:workers";
import { describe, expect, test } from "vitest";

// Keys are prefixed with this file's name: the runtime, and so the rate
// limiter's counters, are shared with every other file in this lane.
const KEY = "smoke";

test("runs inside workerd", () => {
  expect(navigator.userAgent).toBe("Cloudflare-Workers");
});

test("GET /api/health answers with the version from the version_metadata binding", async () => {
  const res = await exports.default.fetch("https://site.test/api/health");

  expect(res.status).toBe(200);
  expect(res.headers.get("Worker-Version")).toBeTruthy();
});

describe("the ratelimits binding from wrangler.jsonc", () => {
  test("the sixth POST in a minute from one IP is a 429", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      // `{}` is a 400 from the validator, which runs after the limiter.
      const res = await exports.default.fetch("https://site.test/api/contact", {
        method: "POST",
        headers: { "CF-Connecting-IP": `${KEY}-ip-1`, "Content-Type": "application/json" },
        body: "{}",
      });
      statuses.push(res.status);
    }

    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
  });
});
