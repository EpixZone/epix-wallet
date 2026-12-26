# Dependency security maintenance

The wallet and documentation site have separate Yarn lockfiles. Run installs
with the repository's Yarn 3.4.1 release and Node 22.22.1 or newer. Audit both
lockfiles, including development dependencies:

```sh
node .yarn/releases/yarn-3.4.1.cjs install --immutable
cd docs
node ../.yarn/releases/yarn-3.4.1.cjs install --immutable
cd ..
trivy fs --scanners vuln --include-dev-deps \
  --skip-dirs node_modules --skip-dirs docs/node_modules .
node .yarn/releases/yarn-3.4.1.cjs test:dependency-security
```

The targeted resolutions keep compatible major versions where patched releases
exist. Version selectors use `package@range`; Yarn 3 does not match the
`package@npm:range` form against ordinary dependency requests.

Both lockfiles use `domutils` 4.1.2. Our Yarn patch re-exports the six
`domhandler` predicates that older selector adapters expect. It leaves
the new traversal and serialization code intact. Remove the patch once
RenderKid and the documentation tools use compatible selector adapters.

Lerna 9 uses `init-package-json` 8.2.2 for `lerna create`. Its template
loader, `promzard`, has [no patched release for GHSA-fc4x-77cm-c82f](https://github.com/advisories/GHSA-fc4x-77cm-c82f).
The root resolution points to an ISC-licensed adaptation of
[`init-package-json` 8.2.2](https://github.com/npm/init-package-json/tree/v8.2.2)
in `etc/lerna-init`. It accepts only Lerna's bundled template, uses fixed
function parameters and passes configuration as data. This removes
`promzard` from the dependency tree. The initializer is only for Lerna.
When upgrading Lerna, check for a fixed upstream loader and run the
package creation regression before retiring the local copy.

The `decode-uri-component` Yarn patch changes only the 0.5.1 module export and
package module type to CommonJS. Its upstream security fix is unchanged. The
older `query-string` dependency expects `require()` to return a callable decoder;
the regression test exercises that consumer with valid and malformed URI input.

React Router 7 and protobufjs 7 are required for published security fixes.
StableLib Ed25519 2.1.0 is the maintainer's
[release rejecting non-canonical signatures and public keys](https://github.com/StableLib/stablelib/releases).
The dependency security tests cover an RFC 8032 signing vector and reject
malleable signatures through the actual WalletConnect relay authentication API.

The documentation site uses Docusaurus 3.10.2 to consume supported versions of
its image parser and development server. The WalletConnect example uses Parcel
2 to remove obsolete Parcel 1 dependency chains. Swiper was removed because no
wallet source imported it.

## Elliptic nonce fix

The wallet resolves requests for `elliptic` to the published
`@mapped/elliptic@6.6.10` fork. Its npm provenance identifies
[commit 309007d](https://github.com/mapped/elliptic/tree/309007dac6091b51cb68e6b71a633e169be47a87).
Comparing both npm tarballs, the only change under `lib/` from
`elliptic@6.6.1` is the nonce-length fix from
[upstream PR 345](https://github.com/indutny/elliptic/pull/345).
It matches the Debian backport the wallet previously applied locally.
Yarn records the fork's published identity and checksum in the lockfile.

The fix preserves the full byte count of generated nonces before truncating
them to the curve order's bit length. This matters for P-521 when the generated
66-byte value starts with zero: the original code loses that byte and skips
the required seven-bit shift. Both the original and corrected signatures can
verify, so a sign/verify round trip is not a sufficient regression test.
Custom nonce callbacks and signing input validation are unchanged.

The dependency security suite exercises a deterministic P-521 leading-zero
case against the wallet's independent Noble implementation and a fixed expected
signature. It also compares 256 secp256k1 and 256 P-256 cases with Noble, including
the CommonJS ethers signing consumer, checks custom nonce retries, and preserves
rejection of malformed messages. Elliptic's unmodified v6.6.1 upstream test suite
passes all 226 tests with the backport applied.

### Browser bundle coverage

Package resolutions do not rewrite libraries embedded inside another package.
The published Firefox release
[`wallet-72a67cb805e8`](https://github.com/EpixZone/epix-wallet/releases/tag/wallet-72a67cb805e8)
contained both the patched external elliptic implementation in `605.bundle.js`
and an embedded elliptic 6.5.4 implementation from
`@ethersproject/signing-key` 5.7.0 in `895.bundle.js`. The archive SHA-256 is
`0a6358d37c04540898ed02072920926c1f4f4baa828a66c889bfbe3ba363fa30`.
The earlier CommonJS consumer tests did not cover this browser ESM entry.
The old implementation is reached through ethers public-key recovery and
conversion helpers used by transaction code; the inspected wrapper selects
`secp256k1`, not P-521.

The signing-key resolution now uses 5.8.0 with a packaging-only Yarn patch to its
browser ESM `lib.esm/index.js` entry. That entry imports the same external,
published fork as the CommonJS entry and uses its `ec`
constructor. The upstream vendored `lib.esm/elliptic.js` file remains in the
installed package, but the entry no longer imports it. Upgrading to unmodified
signing-key 5.8.0 alone would not fix this gap: its browser entry still imports
that file, which embeds unpatched elliptic 6.6.1. The packaging change preserves
the signing-key API and changes no cryptographic algorithm. Browser-entry
regression tests and a production-bundle guard against the vendored file are
necessary checks in addition to CommonJS tests and lockfile scans.

The browser regression builds a minified web-target fixture using the ESM entry.
It checks signing against Noble and CommonJS, public-key recovery/conversion,
ECDH, point addition, and malformed inputs. It also exercises the P-521 nonce
case through the bundled external dependency. Negative controls reject the
upstream vendored copy and an external copy with the nonce backport removed.
The production webpack guard rejects those implementations before emission.
The local Firefox production build passed with one recognized EC implementation
across all 35 emitted JavaScript files: the patched external dependency. The old
embedded implementation was absent. Immutable install, extension typecheck,
all 14 dependency-security tests, and lint/format checks also passed.

SecretJS 1.6.0 also ships a prebuilt browser bundle containing elliptic. Its
installed bundle is independent of the Yarn resolution. The repository
uses SecretJS in the separate `cosmjs-test` integration workspace; it was not
identified in the inspected production wallet release. The signing-key fix
does not establish coverage of that prebuilt SecretJS bundle. Any future
production import or SDK upgrade needs a separate bundle audit.

### Review and migration limits

As of September 30, 2026, upstream PR 345 remains unmerged and has no public
maintainer approval. A
[contributor disputes the change](https://github.com/indutny/elliptic/pull/345#issuecomment-4054096022)
and links an [alternative implementation](https://github.com/drzippie/elliptic/pull/1/files).
That alternative converts the generated bytes to `BN` before truncation again,
which still loses the leading-zero byte count, and mutates the caller's
`options.k`. It is not adopted. Debian's inclusion and passing regression tests
do not establish the security of the whole library or resolve the upstream
dispute.

The backport does not make historical affected signatures safe. The
[original researcher explains](https://github.com/indutny/elliptic/issues/321#issuecomment-2693666464)
that obtaining both an affected old P-521 signature and a corrected deterministic
signature for the same key and message can expose the private key. This can
happen when a message is signed again after updating the library. A local
synthetic-key check confirmed that relationship. Any application that used
affected P-521 signing must assess its historical signatures and key rotation
before re-signing old messages with the same key. Reverting the patch would not
remove already disclosed signatures.

The inspected wallet-owned signing code uses Noble for secp256k1. The inspected
elliptic signing consumers in ethers, CosmJS, Torus metadata, `@toruslabs/eccrypto`,
`secp256k1`, and `tiny-secp256k1` select secp256k1, whose nonce construction is
unchanged by this backport. Torus also constructs an Ed25519 curve object for
key operations; its inspected ECDSA metadata signing selects secp256k1.
No wallet-owned P-521 signing call was found. However, the browser crypto
fallback includes `browserify-sign`, which can select P-521 from a PEM key's
curve identifier. This source review does not prove that every transitive or
future caller is unreachable, and the tests are not a complete cryptographic
audit.

The original package has no patched npm release. If it publishes one, review
the upstream release against the CommonJS and browser regression suites before
removing the fork resolution.

## Legacy Storybook downloader removed

The extension's Storybook commands now use the public `@storybook/core-server`
7.6.24 build APIs directly. The launcher retains the development server on port
6006, the `.storybook` configuration, static output in `storybook-static`, and
the existing dev/build options. The framework, addons, and MDX stories keep their
current versions. The design system uses its own Storybook 10.6.x setup.

Removing the unused general-purpose Storybook 7 CLI also removes its deprecated
`extract` command, `puppeteer-core@2.1.1`, and `extract-zip@1.7.0` from the
dependency graph. This removes both
[CVE-2026-19693](https://github.com/advisories/GHSA-7pqw-9j4j-h8q3) and
[CVE-2026-56876](https://github.com/advisories/GHSA-jmr9-qjv8-65gv).
Those archive extraction paths were development tooling, not wallet runtime
imports. There is no patched `extract-zip` npm release to upgrade to.

## September 2026 scan history

The complete scan, including development dependencies, on September 29, 2026
contained one finding. Both scans included all vulnerability IDs.

| Package | Advisory | Scope and remaining work |
| --- | --- | --- |
| `elliptic@6.6.1` | [CVE-2025-14505](https://github.com/advisories/GHSA-848j-6mx2-7j84) | The wallet previously applied the Debian backport locally. Version-based scanners continued reporting the original package until the switch to the published fork. |

Of the 293 dependency alerts in the original GitHub code-scanning snapshot,
292 are removed by the updated dependency tree. The original elliptic alert
121 is now marked fixed by GitHub, while the same advisory remains open as
[alert 343](https://github.com/EpixZone/epix-wallet/security/code-scanning/343)
at the changed lockfile location. On September 30, the latest main analysis at
`72a67cb805e81f5b62c02b6b29cb59d25731a622` still reports that one open alert.
Neither the backport nor the browser packaging correction clears the affected
npm version. The documentation lockfile has no findings.

## December 2026 scan history

On December 8, 2026, osv-scanner 2.0.2 and Trivy 0.70.0 (the versions the
security workflow uses) each reported the same 81 findings across both
lockfiles. All of them are new advisories against existing dependencies.

These were fixed by moving the pinned resolutions to patched releases in the
same major version:

| Package | Lockfile | From | To | Advisories |
| --- | --- | --- | --- | --- |
| `cross-spawn` | root | 6.0.6 | 6.0.10 | GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f |
| `cross-spawn` | root, docs | 7.0.6 | 7.1.2 | same as above |
| `react-router`, `react-router-dom` | root | 7.18.4 | 7.18.5 | GHSA-2rq8-3rm6-2w8f, GHSA-qhgm-jj2j-75wj |
| `ws` | root, docs | 7.5.13 | 7.5.14 | GHSA-37g9-w4hg-h9qr |
| `ws` | root, docs | 8.22.0 | 8.23.1 | GHSA-37g9-w4hg-h9qr |
| `terser` | root, docs | 5.14.2 to 5.51.2 | 5.51.4 | GHSA-6jpm-p5cq-9q44 |
| `node-forge` | root | 1.4.3 | 1.4.4 | GHSA-w73w-hhm4-q25p |
| `minimatch` | root, docs | 11.0.9 | 11.0.10 | GHSA-3924-r96c-gp9w |
| `http-proxy-middleware` | docs | 2.0.10 | 2.0.12 | GHSA-hvp5-3mrg-q5hg, GHSA-vp89-2qrg-8fwc |
| `websocket-driver` | docs | 0.7.5 | 0.8.3 | 8 advisories, fixed in 0.8.3 |
| `tar` | root, docs | 7.5.22 | 7.5.24 | GHSA-ph3c-p786-j4rp only |
| `semver` | root | 5.7.2 | 5.7.3 | GHSA-rfgr-cjwv-66j6 (added December 18) |
| `semver` | root, docs | 6.3.1 | 6.3.2 | same as above |
| `semver` | root, docs | 7.6.3, 7.7.4, 7.8.5 | 7.8.6 | same as above |

React Router 7.18.5 changes only server rendering and turbo-stream decoding.
The extension uses `HashRouter`, so neither path runs in the wallet.
`react-router-dom` is pinned to the same version because it depends on an exact
`react-router` version. The cross-spawn changes affect only Windows `cmd.exe`
argument escaping. 6.0.10 and 7.1.2 also include the maintainer's fix for a
batch-file regression in the first patched releases. The terser update changes
source map handling only when an input source map is given. The production
extension build emits no source maps.

websocket-driver 0.8 turns off the old draft-75/76 WebSocket protocols by
default. Its public API is the same. It is reached only through
`webpack-dev-server`, `sockjs`, and `faye-websocket` in the docs development
server. `webpack-dev-server` loads its SockJS server only when the server type
is `sockjs`. The default is `ws`, and Docusaurus does not change it.

The stale `ws@^5.1.1` and `ws@^6.x` resolutions match no current request. They
now point at the patched 5.2.8 and 6.2.7 releases so they cannot bring back a
known vulnerable version.

### Remaining findings

After these updates, 46 findings remain in each scanner. They have no fix that
this repository can take yet, so they are accepted as scanner exceptions until
2027-03-31 (see below).

**tar 7.5.24 (22 advisories in each lockfile).** These are fixed only in tar
8.0.0 or later: [CVE-2026-140118](https://github.com/advisories/GHSA-343g-5v7x-x325), [CVE-2026-140119](https://github.com/advisories/GHSA-5qxq-cgm8-6j7r), [CVE-2026-140229](https://github.com/advisories/GHSA-9239-v992-p74f), [CVE-2026-140230](https://github.com/advisories/GHSA-xm6h-2993-3ch9), [CVE-2026-140231](https://github.com/advisories/GHSA-9hmx-4f52-v64x), [CVE-2026-140234](https://github.com/advisories/GHSA-wpwg-r92p-fjjh), [CVE-2026-140235](https://github.com/advisories/GHSA-rgjp-p5j7-w36x), [CVE-2026-140236](https://github.com/advisories/GHSA-qv2w-fc3h-pm27), [CVE-2026-140237](https://github.com/advisories/GHSA-p96f-8xj2-g85p), [CVE-2026-140238](https://github.com/advisories/GHSA-mpg7-vg3p-wc3m), [CVE-2026-140239](https://github.com/advisories/GHSA-ffhw-4r4q-5cwv), [CVE-2026-140240](https://github.com/advisories/GHSA-7c32-79xj-j3jp) (fixed in 8.0.2), [CVE-2026-140241](https://github.com/advisories/GHSA-72fp-85cc-g945), [CVE-2026-140244](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4), [CVE-2026-140245](https://github.com/advisories/GHSA-jmj2-9c5q-vw73), [CVE-2026-140246](https://github.com/advisories/GHSA-hqgx-p3r3-2cfg), [CVE-2026-140247](https://github.com/advisories/GHSA-gvrf-jx37-rjv5), [CVE-2026-140248](https://github.com/advisories/GHSA-6wwr-g865-f46r), [CVE-2026-140249](https://github.com/advisories/GHSA-4pf9-5fpx-xmr6), [CVE-2026-140250](https://github.com/advisories/GHSA-3wwj-8j6r-q339), [CVE-2026-140251](https://github.com/advisories/GHSA-98v3-7xjr-fg83), and [CVE-2026-140252](https://github.com/advisories/GHSA-25mm-r35j-6hgm).
There is no 7.x backport. tar 8 is a new API without Node streams or
callbacks. `node-gyp` pipes downloads through `tar.extract()` with
`stream.pipeline`, and `pacote` uses `tar.x()` and `tar.c()` as streams, so
forcing tar 8 would break them. No release of `node-gyp` (13.1.0), `pacote`
(22.0.2), or `lerna` (10.1.3) uses tar 8 yet.

tar is used only by install, native build, and publish tooling: Yarn's
implicit `node-gyp` for native modules, the root `node-gyp` devDependency,
lerna and its `pacote`, and `cacache`. It is not part of the wallet bundle.
`pacote` extracts integrity-checked npm registry tarballs. `node-gyp` extracts
Node header tarballs downloaded from nodejs.org over HTTPS, but it checks the
SHASUMS file only after extraction, so it relies on HTTPS until then.

**glob 7.2.3 and 8.1.0 (GHSA-c6wh-w8c3-cv3g, CVE-2026-144291, root lockfile).**
The advisory covers every glob version before 14.0.6, but there is no patched
7.x or 8.x release. The bug is in glob 9's ignore handling, which pastes the
`root` or `cwd` path into an ignore pattern and parses it again, so braces in
the path expand. In the installed 7.2.3 and 8.1.0, `ignoreMap` builds the
matcher from the ignore pattern only, and `root` is used only through
`path.join`. These versions do not contain the affected code. glob 7 is used
by jest 29, `test-exclude`, `rimraf` 3, and `node-gyp` 9. glob 8 is used by
`cacache` 16, `@npmcli/map-workspaces` 3, and `unified-engine` 10. These
callers use the callback API that glob 9 removed, so glob cannot be forced
forward. All of them are test, build, or lint tooling.

These findings are accepted as scanner exceptions, limited to exactly these
advisories:

- `osv-scanner.toml` (root lockfile) and `docs/osv-scanner.toml` (docs
  lockfile) list the 22 tar advisory IDs, and the root file also lists
  GHSA-c6wh-w8c3-cv3g for glob. osv-scanner reads the config next to each
  lockfile.
- `.trivyignore.yaml` lists the same advisories by CVE ID, each limited to
  `pkg:npm/tar@7.5.24` or `pkg:npm/glob@7.2.3` and `pkg:npm/glob@8.1.0`. The
  security workflow passes it to Trivy with `trivyignores`.

Every entry expires on 2027-03-31, after which the scan fails again until it is
reviewed. Any new advisory still fails the scan. Remove the tar entries once
node-tar ships 7.x fixes or `node-gyp`, `pacote`, and lerna move to tar 8, and
the glob entries once jest, rimraf, node-gyp, cacache, `@npmcli/map-workspaces`,
and `unified-engine` no longer need glob 7 or 8.
