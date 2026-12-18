// Epix wallet swaps go through the Epix swap page (pages/epix-swap), which
// takes no fee. The upstream Keplr swap page and bridge send are still in the
// source. They add a fee (SwapFeeBps in apps/extension/src/config.ui.ts) paid
// to Keplr's addresses, and they only work when KEPLR_API_ENDPOINT is set:
// pages/ibc-swap/entry.tsx falls back to the Epix page without it, and the
// Skip route queries use it as their base URL. Refuse to build with it set so
// that fee path cannot be turned on by a build variable.
function assertNoUpstreamSwapFeeEndpoint(env) {
  if (env.KEPLR_API_ENDPOINT) {
    throw new Error(
      "KEPLR_API_ENDPOINT must not be set for Epix wallet builds. It enables " +
        "the upstream Keplr swap and bridge-send pages, which charge a fee " +
        "paid to Keplr. Epix swaps use the Epix swap page, which takes no fee."
    );
  }
}

module.exports = { assertNoUpstreamSwapFeeEndpoint };
