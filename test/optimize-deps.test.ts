import { resolveConfig } from "vite";
import { describe, expect, test } from "vitest";
import { payloadOptimizeDeps } from "../src/optimize-deps.ts";

// e2e suites install with npm, and its flat layout hides the crash these excludes prevent
const STORAGE_ADAPTER = "@payloadcms/storage-r2";

async function resolveExcludes(
	options: Parameters<typeof payloadOptimizeDeps>[0],
	environments: string[],
	existingExclude: string[] = [],
) {
	const config = await resolveConfig(
		{
			configFile: false,
			logLevel: "silent",
			plugins: [payloadOptimizeDeps(options)],
			environments: Object.fromEntries(
				environments.map((name) => [
					name,
					{ optimizeDeps: { exclude: existingExclude } },
				]),
			),
		},
		"serve",
	);

	return Object.fromEntries(
		environments.map((name) => [
			name,
			config.environments[name]?.optimizeDeps.exclude ?? [],
		]),
	);
}

describe("payloadOptimizeDeps: server-only excludes", () => {
	test("excludes storage adapters from every server optimizer, not the client's", async () => {
		const worker = `worker_${crypto.randomUUID().slice(0, 8)}`;
		const excludes = await resolveExcludes({}, [
			"client",
			"rsc",
			"ssr",
			worker,
		]);

		const { client, rsc, ssr, [worker]: custom } = excludes;

		expect(rsc).toContain(STORAGE_ADAPTER);
		expect(ssr).toContain(STORAGE_ADAPTER);
		expect(custom).toContain(STORAGE_ADAPTER);
		expect(client).not.toContain(STORAGE_ADAPTER);
	});

	test("treats a renamed client environment as the client", async () => {
		const clientEnv = `browser_${crypto.randomUUID().slice(0, 8)}`;
		const excludes = await resolveExcludes({ clientEnv }, [
			clientEnv,
			"client",
		]);

		const { client, [clientEnv]: renamed } = excludes;

		expect(renamed).not.toContain(STORAGE_ADAPTER);
		expect(client).toContain(STORAGE_ADAPTER);
	});

	test("keeps excludes another plugin already declared", async () => {
		const existing = `pkg-${crypto.randomUUID()}`;
		const excludes = await resolveExcludes({}, ["rsc"], [existing]);

		const { rsc } = excludes;

		expect(rsc).toContain(existing);
		expect(rsc).toContain(STORAGE_ADAPTER);
	});
});
