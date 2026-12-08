import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build, createServer } from "vite";
import { afterEach, assert, describe, expect, test } from "vitest";
import { payloadCjsTransform } from "../src/cjs-transform.ts";

const roots: string[] = [];

afterEach(async () => {
	await Promise.all(
		roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
	);
});

// Entry require()s a sibling CJS file and calls it, like truncate-utf8-bytes
async function createFixture() {
	const root = await mkdtemp(path.join(tmpdir(), "cjs-transform-"));
	roots.push(root);

	const pkg = path.join(root, "node_modules", "cjs-chain");
	await mkdir(path.join(pkg, "lib"), { recursive: true });

	const suffix = crypto.randomUUID();

	await writeFile(
		path.join(pkg, "package.json"),
		JSON.stringify({ name: "cjs-chain", main: "index.js" }),
	);
	await writeFile(
		path.join(pkg, "lib", "tag.js"),
		"module.exports = function tag(suffix, s) { return s + suffix; };",
	);
	await writeFile(
		path.join(pkg, "index.js"),
		`var tag = require("./lib/tag");\nmodule.exports = tag.bind(null, ${JSON.stringify(suffix)});`,
	);
	await writeFile(
		path.join(root, "entry.js"),
		'import tagged from "cjs-chain";\nexport const result = tagged("x");',
	);

	return { root, pkg, suffix };
}

describe("cjs-transform module.exports wrapping", () => {
	test("a production client build keeps require() of a CJS file returning its module.exports", async () => {
		const { root, suffix } = await createFixture();

		await build({
			root,
			configFile: false,
			logLevel: "silent",
			plugins: [payloadCjsTransform()],
			build: {
				minify: false,
				lib: {
					entry: path.join(root, "entry.js"),
					formats: ["es"],
					fileName: "out",
				},
			},
		});

		const bundle: unknown = await import(
			pathToFileURL(path.join(root, "dist", "out.mjs")).href
		);

		expect(bundle).toMatchObject({ result: `x${suffix}` });
	});

	test("the dev client still wraps CJS files served outside pre-bundling", async () => {
		const { root, pkg } = await createFixture();

		const server = await createServer({
			root,
			configFile: false,
			logLevel: "silent",
			plugins: [payloadCjsTransform()],
			server: { middlewareMode: true, ws: false },
			optimizeDeps: { noDiscovery: true },
		});

		try {
			const result = await server.environments.client.transformRequest(
				`/@fs${path.join(pkg, "lib", "tag.js")}`,
			);

			assert(result, "expected the dev server to transform the CJS file");
			expect(result.code).toContain("export default module.exports");
		} finally {
			await server.close();
		}
	});
});
