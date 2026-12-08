import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";
import { payloadRscRuntime } from "../src/rsc-runtime.ts";
import { payloadWorkerdCompat } from "../src/workerd-compat.ts";
import { callTransform, transformedCode } from "./transform.ts";

// Fixtures copy the published packages' shapes, so drift upstream shows only in the e2e suites
const UNDICI_ID = "/node_modules/undici/lib/util/runtime-features.js";
const RSDW_ID =
	"/node_modules/react-server-dom-webpack/cjs/react-server-dom-webpack-server.edge.development.js";

const workerdCompat = payloadWorkerdCompat();

function guardMetaUrl(
	code: string,
	id = "/node_modules/payload/dist/index.js",
) {
	return transformedCode(callTransform(workerdCompat, "rsc", code, id));
}

describe("workerd-undici-feature-detect", () => {
	test("wraps the probe's body so a throwing lazy require reports false", () => {
		const code = `const lazyLoaders = { crypto: () => require("node:crypto") };
function detectRuntimeFeatureByExportedProperty(feature, property) {
  const module = lazyLoaders[feature]();
  return typeof module[property] === "function";
}
module.exports = { detectRuntimeFeatureByExportedProperty };`;

		const out = transformedCode(
			callTransform(workerdCompat, "rsc", code, UNDICI_ID),
		);

		expect(out)
			.toBe(`const lazyLoaders = { crypto: () => require("node:crypto") };
function detectRuntimeFeatureByExportedProperty(feature, property) { try {
  const module = lazyLoaders[feature]();
  return typeof module[property] === "function";
} catch { return false } }
module.exports = { detectRuntimeFeatureByExportedProperty };`);

		const sandbox = { require: () => {}, module: { exports: {} } };
		runInNewContext(out, sandbox);
		expect(
			runInNewContext(
				'module.exports.detectRuntimeFeatureByExportedProperty("crypto", "hash")',
				sandbox,
			),
		).toBe(false);
	});

	test("leaves a same-named function with a different arity alone", () => {
		const code =
			"function detectRuntimeFeatureByExportedProperty(feature) { return feature; }";

		expect(
			callTransform(workerdCompat, "rsc", code, UNDICI_ID),
		).toBeUndefined();
	});
});

describe("workerd-import-meta-url-guard", () => {
	test("guards fileURLToPath and createRequire calls on import.meta.url", () => {
		expect(
			guardMetaUrl(`const dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);`),
		)
			.toBe(`const dirname = path.dirname(fileURLToPath(import.meta.url ?? "file:///"));
const require = createRequire(import.meta.url ?? "file:///");`);
	});

	test("guards a call whose argument carries a comment", () => {
		// Bundlers emit this form
		expect(
			guardMetaUrl(`createRequire(import.meta.url);
const _dirname = fileURLToPath(
	/** #__KEEP__ */
	import.meta.url
);`),
		).toBe(`createRequire(import.meta.url ?? "file:///");
const _dirname = fileURLToPath(
	/** #__KEEP__ */
	import.meta.url ?? "file:///"
);`);
	});

	test("keeps offsets right after non-ASCII source", () => {
		expect(
			guardMetaUrl(`const greeting = "héllo — 👋";
const require = createRequire(import.meta.url);`),
		).toBe(`const greeting = "héllo — 👋";
const require = createRequire(import.meta.url ?? "file:///");`);
	});

	test("parses TypeScript by the module's extension", () => {
		expect(
			guardMetaUrl(
				`const filename: string = fileURLToPath(import.meta.url);`,
				"/src/payload.config.ts?v=1",
			),
		).toBe(
			`const filename: string = fileURLToPath(import.meta.url ?? "file:///");`,
		);
	});

	test("leaves a module that does not parse unchanged", () => {
		const code = "const require = createRequire(import.meta.url) +;";

		expect(
			callTransform(workerdCompat, "rsc", code, "/node_modules/x/index.js"),
		).toBeUndefined();
	});

	test("leaves other arguments and callees alone", () => {
		const code = `fileURLToPath(import.meta.url);
fileURLToPath(new URL(".", import.meta.url));
other(import.meta.url);
createRequire(import.meta.url, extra);`;

		expect(guardMetaUrl(code))
			.toBe(`fileURLToPath(import.meta.url ?? "file:///");
fileURLToPath(new URL(".", import.meta.url));
other(import.meta.url);
createRequire(import.meta.url, extra);`);
	});
});

describe("rsc-serializer-throws", () => {
	const rscRuntime = payloadRscRuntime();

	test("returns undefined from every Client Component throw, comma form included", () => {
		const code = `function renderModelDestructive(value) {
  if (typeof value === "function")
    throw Error("Functions cannot be passed directly to Client Components unless you explicitly expose it by marking it with \\"use server\\".");
  if (value instanceof RegExp)
    throw ((describeObjectForErrorMessage(value), Error("Only plain objects can be passed to Client Components from Server Components. «RegExp»")));
  if (typeof value === "symbol") throw Error("Symbols cannot be passed to a Server Function.");
  return value;
}`;

		const out = transformedCode(
			callTransform(rscRuntime, "rsc", code, RSDW_ID),
		);

		expect(out).toBe(`function renderModelDestructive(value) {
  if (typeof value === "function")
    return undefined
  if (value instanceof RegExp)
    return undefined
  if (typeof value === "symbol") throw Error("Symbols cannot be passed to a Server Function.");
  return value;
}`);
	});

	test("leaves react-server-dom-webpack alone outside the rsc environment", () => {
		const code = `throw Error("Only plain objects can be passed to Client Components.");`;

		expect(callTransform(rscRuntime, "ssr", code, RSDW_ID)).toBeUndefined();
	});
});

describe("rsc-runtime-stubs", () => {
	const rscRuntime = payloadRscRuntime();

	test("loads drizzle-kit/api from a static import where Payload imports its resolved path", () => {
		const code = `import nodeModule from 'node:module';
import { dynamicImport } from 'payload';
const load = ()=>{
    const require = nodeModule.createRequire(from);
    return dynamicImport(require.resolve('drizzle-kit/api'));
};`;

		const out = transformedCode(
			callTransform(
				rscRuntime,
				"rsc",
				code,
				"/node_modules/@payloadcms/drizzle/dist/sqlite/createRequireDrizzleKit.js",
			),
		);

		expect(out).toBe(`import * as __payloadDrizzleKitApi from "drizzle-kit/api";
import nodeModule from 'node:module';
import { dynamicImport } from 'payload';
const load = ()=>{
    const require = nodeModule.createRequire(from);
    return Promise.resolve(__payloadDrizzleKitApi);
};`);
	});

	test("loads drizzle-kit/api from a static import where Payload requires it", () => {
		const code = `const { pushSchema } = require('drizzle-kit/api');`;

		const out = transformedCode(
			callTransform(
				rscRuntime,
				"rsc",
				code,
				"/node_modules/@payloadcms/drizzle/dist/postgres/requireDrizzleKit.js",
			),
		);

		expect(out).toBe(`import * as __payloadDrizzleKitApi from "drizzle-kit/api";
const { pushSchema } = __payloadDrizzleKitApi;`);
	});
});
