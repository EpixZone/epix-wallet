/* eslint-disable @typescript-eslint/no-var-requires */
// Run with: node --test scripts/swap-fee-guard.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { assertNoUpstreamSwapFeeEndpoint } = require("./swap-fee-guard.cjs");

test("a build with KEPLR_API_ENDPOINT set is refused", () => {
  assert.throws(
    () =>
      assertNoUpstreamSwapFeeEndpoint({
        KEPLR_API_ENDPOINT: "https://api.example",
      }),
    /KEPLR_API_ENDPOINT must not be set/
  );
});

test("a build without KEPLR_API_ENDPOINT is allowed", () => {
  assertNoUpstreamSwapFeeEndpoint({});
  assertNoUpstreamSwapFeeEndpoint({ KEPLR_API_ENDPOINT: "" });
});

test("the extension webpack config runs the guard", () => {
  const config = fs.readFileSync(
    path.resolve(__dirname, "../apps/extension/webpack.config.js"),
    "utf8"
  );
  assert.match(config, /require\("\.\.\/\.\.\/scripts\/swap-fee-guard\.cjs"\)/);
  assert.match(config, /assertNoUpstreamSwapFeeEndpoint\(process\.env\);/);
});
