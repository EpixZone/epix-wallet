// Adapted from npm/init-package-json 8.2.2 for the template used by Lerna 9.
const { readFile } = require("node:fs/promises");
const { createRequire } = require("node:module");
const { compileFunction } = require("node:vm");
const path = require("path");
const semver = require("semver");
const { read } = require("read");
const util = require("util");
const PackageJson = require("@npmcli/package-json");

// Lerna reads configuration from the receiver of its built-in template.
// Never turn configuration keys into JS source or accept a user-supplied script.
const template = require.resolve("@lerna/create/lib/lerna-module-data");

function prompt(label, fallback, validate = (value) => value) {
  const defaultValue = Array.isArray(fallback) ? fallback.join(" ") : fallback;
  return async () => {
    for (;;) {
      const value = validate(
        await read({ prompt: label + ":", default: defaultValue })
      );
      if (!(value instanceof Error && value.notValid)) return value;
      console.log(value.message);
    }
  };
}

async function render(input, context) {
  if (input !== template) {
    throw new TypeError("Expected the built-in Lerna template");
  }
  const fields = {};
  const fill = compileFunction(
    await readFile(template, "utf8"),
    ["exports", "require"],
    { filename: template }
  );
  fill.call({ ...context, prompt }, fields, createRequire(template));
  // Lerna returns plain values, deferred prompts, and Node-style callbacks.
  // A callback can itself return a prompt, as in the repository field.
  for (const key of Object.keys(fields)) {
    while (typeof fields[key] === "function") {
      const fn = fields[key];
      fields[key] = await (fn.length ? util.promisify(fn)() : fn());
    }
  }
  return fields;
}

const extras = [
  "bundleDependencies",
  "gypfile",
  "serverjs",
  "scriptpath",
  "readme",
  "bin",
  "githead",
  "fillTypes",
  "normalizeData",
];

const isYes = (c) =>
  !!(c.get("yes") || c.get("y") || c.get("force") || c.get("f"));

const getConfig = (c) => {
  // Lerna supplies an npm config object. Direct callers can use a plain object.
  if (typeof c.get !== "function") {
    const data = c;
    return {
      get: (k) => data[k],
      toJSON: () => data,
    };
  }
  return c;
};

const stringifyPerson = (p) => {
  const { name, url, web, email, mail } = p;
  const u = url || web;
  const e = email || mail;
  return `${name}${e ? ` <${e}>` : ""}${u ? ` (${u})` : ""}`;
};
async function init(dir, input, c = {}) {
  const config = getConfig(c);
  const yes = isYes(config);
  const packageFile = path.resolve(dir, "package.json");

  // read what's already there to inform our prompts
  const pkg = await PackageJson.load(dir, { create: true });
  await pkg.normalize();

  if (!semver.valid(pkg.content.version)) {
    delete pkg.content.version;
  }

  const fields = await render(input, {
    yes,
    config,
    basename: path.basename(dir),
    package: pkg.content,
  });

  for (const [k, v] of Object.entries(fields)) {
    if (v != null) {
      pkg.content[k] = v;
    }
  }

  await pkg.normalize({ steps: extras });

  // Undo the author expansion performed by normalizeData.
  if (pkg.content.author) {
    pkg.content.author = stringifyPerson(pkg.content.author);
  }

  delete pkg.content.readme;
  delete pkg.content.readmeFilename;
  delete pkg.content._id;
  delete pkg.content.gitHead;

  // if the repo is empty, remove it.
  if (!pkg.content.repository) {
    delete pkg.content.repository;
  }

  // readJson filters out empty descriptions, but init-package-json
  // traditionally leaves them alone
  if (!pkg.content.description) {
    pkg.content.description = fields.description;
  }

  // optionalDependencies don't need to be repeated in two places
  if (pkg.content.dependencies) {
    if (pkg.content.optionalDependencies) {
      for (const name of Object.keys(pkg.content.optionalDependencies)) {
        delete pkg.content.dependencies[name];
      }
    }
    if (Object.keys(pkg.content.dependencies).length === 0) {
      delete pkg.content.dependencies;
    }
  }

  const stringified = JSON.stringify(pkg.content, null, 2) + "\n";
  const msg = util.format("%s:\n\n%s\n", packageFile, stringified);

  if (yes) {
    await pkg.save();
    if (!config.get("silent")) {
      // eslint-disable-next-line no-console
      console.log(`Wrote to ${msg}`);
    }
    return pkg.content;
  }

  // eslint-disable-next-line no-console
  console.log(`About to write to ${msg}`);
  const ok = await read({ prompt: "Is this OK? ", default: "yes" });
  if (!ok || !ok.toLowerCase().startsWith("y")) {
    // eslint-disable-next-line no-console
    console.log("Aborted.");
    return;
  }

  await pkg.save({ sort: true });
  return pkg.content;
}

module.exports = init;
module.exports.yes = isYes;
