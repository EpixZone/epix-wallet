/* eslint-disable @typescript-eslint/no-var-requires */
const webpack = require("webpack");
const path = require("path");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const ForkTsCheckerWebpackPlugin = require("fork-ts-checker-webpack-plugin");
const CopyWebpackPlugin = require("copy-webpack-plugin");
const BundleAnalyzerPlugin =
  require("webpack-bundle-analyzer").BundleAnalyzerPlugin;
const fs = require("fs");
const {
  EllipticBuildGuardPlugin,
} = require("../../scripts/elliptic-build-guard.cjs");
const {
  assertNoUpstreamSwapFeeEndpoint,
} = require("../../scripts/swap-fee-guard.cjs");

// No Epix build may enable the upstream Keplr swap fee path.
assertNoUpstreamSwapFeeEndpoint(process.env);

const analyticsEnvironmentKeys = [
  "KEPLR_EXT_AMPLITUDE_API_KEY",
  "KEPLR_EXT_ANALYTICS_API_URL",
  "KEPLR_EXT_ANALYTICS_API_AUTH_TOKEN",
  "KEPLR_EXT_GOOGLE_MEASUREMENT_ID",
  "KEPLR_EXT_GOOGLE_API_KEY_FOR_MEASUREMENT",
];
const analyticsConfigured = analyticsEnvironmentKeys.some((key) =>
  Boolean(process.env[key])
);

// Store artifacts require real, public policy pages, supplied by the operator.
if (process.env.EPIX_MOBILE_STORE_BUILD === "1") {
  if (analyticsConfigured) {
    throw new Error(
      "The mobile privacy policy requires wallet analytics to be disabled. Remove analytics credentials before building for the stores."
    );
  }
  for (const key of ["EPIX_TERMS_URL", "EPIX_PRIVACY_URL"]) {
    let valid = false;
    try {
      const url = new URL(process.env[key] || "");
      valid =
        url.protocol === "https:" &&
        !["discord.gg", "localhost"].includes(url.hostname);
    } catch (_) {
      /* Missing/invalid URL fails the release build below. */
    }
    if (!valid)
      throw new Error(
        `${key} must point to the operator's published HTTPS policy page`
      );
  }
}

const isBuildManifestV2 = process.env.BUILD_MANIFEST_V2 === "true";

const isEnvDevelopment = process.env.NODE_ENV !== "production";
const isDisableSplitChunks = process.env.DISABLE_SPLIT_CHUNKS === "true";
const isEnvAnalyzer = process.env.ANALYZER === "true";
const commonResolve = (dir) => ({
  extensions: [".ts", ".tsx", ".js", ".jsx"],
  alias: {
    assets: path.resolve(__dirname, dir),
  },
});
const altResolve = () => {
  const p = path.resolve(__dirname, "./src/keplr-wallet-private/index.ts");

  if (fs.existsSync(p)) {
    return {
      alias: {
        "keplr-wallet-private": path.resolve(
          __dirname,
          "./src/keplr-wallet-private/index.ts"
        ),
      },
    };
  }

  return {};
};
const baseResolve = commonResolve("src/public/assets");
const privateResolve = altResolve();
const tsRule = { test: /\.tsx?$/, loader: "ts-loader" };
const fileRule = {
  test: /\.(svg|png|webm|mp4|jpe?g|gif|woff|woff2|eot|ttf)$/i,
  type: "asset/resource",
  generator: {
    filename: "assets/[name][ext]",
  },
};

const keplrLogoBase64 = `data:image/png;base64,${fs.readFileSync(
  "src/public/assets/icon/icon-128.png",
  "base64"
)}`;

module.exports = {
  name: "extension",
  mode: isEnvDevelopment ? "development" : "production",
  // In development environment, turn on source map.
  devtool: isEnvDevelopment ? "cheap-source-map" : false,
  // In development environment, webpack watch the file changes, and recompile
  watch: isEnvDevelopment,
  entry: {
    popup: ["./src/index.tsx"],
    mobileShim: ["./src/mobile-shim.ts"],
    mobileProvider: ["./src/mobile-provider.ts"],
    register: ["./src/register.tsx"],
    blocklist: ["./src/pages/blocklist/index.tsx"],
    ledgerGrant: ["./src/ledger-grant.tsx"],
    background: ["./src/background/background.ts"],
    contentScripts: ["./src/content-scripts/content-scripts.ts"],
    injectedScript: ["./src/content-scripts/inject/injected-script.ts"],
  },
  output: {
    // The Firefox packaging step copies this entire generated directory.
    clean:
      isBuildManifestV2 &&
      !isEnvDevelopment &&
      process.env.BUILD_OUTPUT === "build/manifest-v2",
    path: path.resolve(
      __dirname,
      isEnvDevelopment ? "dist" : process.env.BUILD_OUTPUT || "build/default"
    ),
    filename: "[name].bundle.js",
    // Firefox 102+ has globalThis. Avoid Webpack's legacy Function fallback.
    ...(isBuildManifestV2 ? { environment: { globalThis: true } } : {}),
  },
  optimization: {
    // Scope hoisting (module concatenation) mangled cross-module top-level
    // consts into a shared scope, and terser then produced a wrong reference:
    // the background icon loop `for (const size of ICON_SIZES)` was emitted
    // iterating a NUMBER constant instead of the array, throwing "M is not
    // iterable" on every status update. Disabling concatenation keeps each
    // module's bindings separate, at a small bundle-size cost.
    concatenateModules: false,
    splitChunks: {
      chunks(chunk) {
        if (isDisableSplitChunks) {
          return false;
        }

        const servicePackages = [
          "contentScripts",
          "injectedScript",
          "mobileProvider",
        ];

        if (!isBuildManifestV2) {
          servicePackages.push("background");
        }

        return !servicePackages.includes(chunk.name);
      },
      cacheGroups: {
        ...(() => {
          const res = {
            popup: {
              maxSize: 3_000_000,
              maxInitialRequests: 100,
              maxAsyncRequests: 100,
            },
            register: {
              maxSize: 3_000_000,
              maxInitialRequests: 100,
              maxAsyncRequests: 100,
            },
            blocklist: {
              maxSize: 3_000_000,
              maxInitialRequests: 100,
              maxAsyncRequests: 100,
            },
            ledgerGrant: {
              maxSize: 3_000_000,
              maxInitialRequests: 100,
              maxAsyncRequests: 100,
            },
          };

          if (isBuildManifestV2) {
            res.background = {
              maxSize: 3_000_000,
              maxInitialRequests: 100,
              maxAsyncRequests: 100,
            };
          }

          return res;
        })(),
      },
    },
  },
  resolve: {
    ...baseResolve,
    ...privateResolve,
    alias: {
      ...baseResolve.alias,
      ...privateResolve.alias,
      ...(isBuildManifestV2
        ? {
            // Firefox already selects the native branch of function-bind.
            "function-bind$": path.resolve(
              __dirname,
              "browser-native-bind.cjs"
            ),
            // These published versions discover generator constructors through
            // native syntax. Keep one full intrinsic table for all consumers.
            "get-intrinsic$": require.resolve("get-intrinsic"),
            // Old typed-array helpers embed their own intrinsic table.
            // Current es-abstract delegates this same helper to gopd.
            "es-abstract/helpers/getOwnPropertyDescriptor$":
              require.resolve("gopd"),
            "is-generator-function$": require.resolve("is-generator-function"),
            "lodash.debounce$": require.resolve("lodash/debounce"),
            "lodash.throttle$": require.resolve("lodash/throttle"),
            // Wallet animations use SVG without expressions or effects.
            "lottie-web$": require.resolve(
              "lottie-web/build/player/lottie_light"
            ),
          }
        : {}),
    },
    fallback: {
      os: require.resolve("os-browserify/browser"),
      buffer: require.resolve("buffer/"),
      http: require.resolve("stream-http"),
      https: require.resolve("https-browserify"),
      crypto: require.resolve("crypto-browserify"),
      stream: require.resolve("stream-browserify"),
      process: require.resolve("process/browser"),
      zlib: require.resolve("browserify-zlib"),
    },
  },
  module: {
    rules: [
      ...(isBuildManifestV2
        ? [
            {
              // Both Lodash module formats request their global from _root.
              test: /[\\/]node_modules[\\/]lodash(?:-es)?[\\/]/,
              resolve: {
                alias: {
                  "./_root$": path.resolve(__dirname, "browser-global.cjs"),
                  "./_root.js$": path.resolve(__dirname, "browser-global.cjs"),
                },
              },
            },
          ]
        : []),
      tsRule,
      fileRule,
      {
        test: /\.m?js/,
        resolve: {
          fullySpecified: false,
        },
      },
      {
        test: /\.css$/i,
        use: ["style-loader", "css-loader"],
      },
    ],
  },
  plugins: [
    new EllipticBuildGuardPlugin(),
    {
      apply(compiler) {
        compiler.hooks.thisCompilation.tap(
          "EpixMobileBuildInfo",
          (compilation) => {
            compilation.hooks.processAssets.tap(
              {
                name: "EpixMobileBuildInfo",
                stage: webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
              },
              () => {
                const { execFileSync } = require("node:child_process");
                // Build provenance must use the installed system Git, never an
                // executable injected through a workspace-modified PATH.
                const gitExecutable =
                  process.platform === "win32"
                    ? String.raw`C:\Program Files\Git\cmd\git.exe`
                    : "/usr/bin/git";
                const git = (...args) =>
                  execFileSync(gitExecutable, args, {
                    cwd: __dirname,
                    encoding: "utf8",
                  }).trim();
                compilation.emitAsset(
                  "epix-mobile-build.json",
                  new webpack.sources.RawSource(
                    JSON.stringify(
                      {
                        schema: 1,
                        providerProtocol: 1,
                        revision: git("rev-parse", "HEAD"),
                        modifiedSource:
                          git(
                            "status",
                            "--porcelain",
                            "--untracked-files=normal"
                          ).length > 0,
                        termsURL: process.env.EPIX_TERMS_URL || "",
                        privacyURL: process.env.EPIX_PRIVACY_URL || "",
                        analyticsConfigured,
                      },
                      null,
                      2
                    ) + "\n"
                  )
                );
              }
            );
          }
        );
      },
    },
    new webpack.ProvidePlugin({
      process: "process/browser",
      Buffer: ["buffer", "Buffer"],
    }),
    new webpack.DefinePlugin({
      "process.env.BUILD_MANIFEST_V2": JSON.stringify(
        String(isBuildManifestV2)
      ),
      "process.env.EPIX_MV2_PROVIDER_ID": JSON.stringify(
        isBuildManifestV2
          ? require("./src/manifest.v2.firefox.json").applications.gecko.id
          : ""
      ),
    }),
    new webpack.EnvironmentPlugin({
      EPIX_TERMS_URL: "",
      EPIX_PRIVACY_URL: "",
      NODE_ENV: isEnvDevelopment ? "development" : "production",
      // XXX: SC_DISABLE_SPEEDY is used for force enabling speedy mode for styled-components.
      //      According to the document, styled-components injects stylings to <style /> tag for each class name if development mode.
      //      However, on production mode, it injects stylings by using CSSOM.
      //      Probably, if development mode, this difference makes the blinking styling for transition components which changes the styling by JS code.
      //      At present, rather than fixing this for development mode, We fix this by forcing cssom to be enabled, and will fix this later when we have time.
      SC_DISABLE_SPEEDY: false,
      KEPLR_EXT_ETHEREUM_ENDPOINT: "",
      KEPLR_EXT_ANALYTICS_API_AUTH_TOKEN: "",
      KEPLR_EXT_ANALYTICS_API_URL: "",
      KEPLR_EXT_COINGECKO_ENDPOINT: "",
      KEPLR_EXT_COINGECKO_GETPRICE: "",
      KEPLR_EXT_COINGECKO_COIN_DATA_BY_TOKEN_ADDRESS: "",
      KEPLR_EXT_CHAIN_REGISTRY_URL: "",
      KEPLR_EXT_GOOGLE_MEASUREMENT_ID: "",
      KEPLR_EXT_GOOGLE_API_KEY_FOR_MEASUREMENT: "",
      KEPLR_EXT_AMPLITUDE_API_KEY: "",
      KEPLR_EXT_TOKEN_FACTORY_BASE_URL: "",
      KEPLR_EXT_TOKEN_FACTORY_URI: "",
      KEPLR_EXT_TX_HISTORY_BASE_URL: "",
      KEPLR_EXT_TX_HISTORY_TEST_BASE_URL: "https://satellite-develop.keplr.app",
      KEPLR_EXT_CONFIG_SERVER: "",
      WC_PROJECT_ID: "",
      KEPLR_EXT_EIP6963_PROVIDER_INFO_NAME: "Epix Wallet",
      KEPLR_EXT_EIP6963_PROVIDER_INFO_RDNS: "zone.epix.wallet",
      KEPLR_EXT_EIP6963_PROVIDER_INFO_ICON: keplrLogoBase64,
      KEPLR_EXT_STARKNET_PROVIDER_INFO_ID: "keplr",
      KEPLR_EXT_STARKNET_PROVIDER_INFO_NAME: "Epix Wallet",
      KEPLR_EXT_STARKNET_PROVIDER_INFO_ICON: keplrLogoBase64,
      SKIP_API_KEY: "",
      KEPLR_EXT_PROVIDER_META_ID: "",
      KEPLR_API_ENDPOINT: "",
      KEPLR_EXT_TX_CODEC_BASE_URL: "",
      KEPLR_EXT_TOPUP_BASE_URL: "",
      KEPLR_EXT_TOPUP_API_KEY: "",
    }),
    new ForkTsCheckerWebpackPlugin(),
    new CopyWebpackPlugin({
      patterns: [
        { from: "../../LICENSE", to: "LICENSE.txt" },
        { from: "../../NOTICE", to: "NOTICE.txt" },
        ...(() => {
          if (isBuildManifestV2) {
            return [
              {
                from: "./src/manifest.v2.json",
                to: "./manifest.json",
              },
            ];
          }

          return [
            {
              from: "./src/manifest.v3.json",
              to: "./manifest.json",
            },
          ];
        })(),
        {
          from: "../../node_modules/webextension-polyfill/dist/browser-polyfill.js",
          to: "./",
        },
      ],
    }),
    // popup.html과 sidePanel.html은 사실 동일하다.
    // 단지 popup에서 실행되었는지 sidePanel에서 실행되었는지를
    // js에서 파일 이름으로 알아내기 위해서 분리했다.
    new HtmlWebpackPlugin({
      template: "./src/index.html",
      filename: "popup.html",
      chunks: ["popup"],
    }),
    new HtmlWebpackPlugin({
      template: "./src/index.html",
      filename: "sidePanel.html",
      chunks: ["popup"],
    }),
    new HtmlWebpackPlugin({
      // register.html has its own template so its viewport meta can be
      // documented separately: the register scenes are responsive and rely
      // on a device-width viewport on the mobile shells.
      template: "./src/register.html",
      filename: "register.html",
      chunks: ["register"],
    }),
    // The mobile wallet pages (iOS WKWebView, served by the embedded node):
    // the shim provides the WebExtension APIs, and the background services
    // run in the same document as the UI. chunksSortMode manual keeps the
    // shim first so the browser global exists before any bundle runs.
    new HtmlWebpackPlugin({
      template: "./src/mobile.html",
      filename: "mobile.html",
      chunks: ["mobileShim", "background", "popup"],
      chunksSortMode: "manual",
    }),
    new HtmlWebpackPlugin({
      template: "./src/mobile-register.html",
      filename: "mobile-register.html",
      chunks: ["mobileShim", "background", "register"],
      chunksSortMode: "manual",
    }),
    new HtmlWebpackPlugin({
      template: "./src/blocklist.html",
      filename: "blocklist.html",
      chunks: ["blocklist"],
    }),
    new HtmlWebpackPlugin({
      template: "./src/index.html",
      filename: "ledger-grant.html",
      chunks: ["ledgerGrant"],
    }),
    ...(() => {
      if (isBuildManifestV2) {
        return [
          new HtmlWebpackPlugin({
            template: "./src/background.html",
            filename: "background.html",
            chunks: ["background"],
          }),
        ];
      }

      return [];
    })(),
    new BundleAnalyzerPlugin({
      analyzerMode: isEnvAnalyzer ? "server" : "disabled",
    }),
  ],
};
