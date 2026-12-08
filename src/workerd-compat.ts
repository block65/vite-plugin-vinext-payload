import type { ESTree, EnvironmentOptions, Plugin } from "vite";
import { editModule } from "./ast-edit.ts";
import { logger } from "./logger.ts";
import type { PatchDeclaration } from "./patch-manifest.ts";

export const consoleCreateTaskPatch = {
	id: "workerd-console-createtask",
	kind: "transform",
	targets: ["react — any module calling console.createTask (dev mode)"],
	reason:
		"workerd's node:console defines console.createTask but throws 'not implemented' when called; React 19 dev mode calls it for async stack traces",
	removeWhen: "workerd makes console.createTask a no-op instead of throwing",
} satisfies PatchDeclaration;

export const undiciFeatureDetectPatch = {
	id: "workerd-undici-feature-detect",
	kind: "transform",
	targets: ["undici — runtime-features detection"],
	reason:
		"Rolldown converts undici's lazy require('node:*') into a void-returning ESM initializer, so its feature probe reads a property off undefined and throws instead of returning false",
	removeWhen:
		"Rolldown preserves require() semantics for externalized node builtins, or undici guards its probe",
} satisfies PatchDeclaration;

export const importMetaUrlGuardPatch = {
	id: "workerd-import-meta-url-guard",
	kind: "transform",
	targets: [
		"any server-environment module calling fileURLToPath(import.meta.url) or createRequire(import.meta.url)",
	],
	reason:
		"bundled asset modules in workerd can see import.meta.url as undefined, crashing module init",
	upstreamIssues: ["https://github.com/cloudflare/vinext/pull/2942"],
	removeWhen:
		"vinext >= 1.0.0-beta.7 rewrites dependency import.meta.url reads itself (#2942), which makes this inert under vinextPayload(); vinextPayloadWorker() runs without vinext and still relies on it. Remove when workerd provides import.meta.url for bundled modules, or @cloudflare/vite-plugin rewrites it the way vinext does",
} satisfies PatchDeclaration;

export const nodeBuiltinShimsPatch = {
	id: "workerd-node-builtin-shims",
	kind: "stub",
	targets: ["node:* imports in workerd environments → unenv/node/*"],
	reason:
		"workerd does not provide Node builtins; unenv's shims keep transitive imports loadable",
	removeWhen:
		"workerd's node compatibility covers the builtins Payload pulls in",
} satisfies PatchDeclaration;

// Workerd's node:console polyfill defines console.createTask but throws
// "not implemented" when called. React 19 dev mode checks for its
// existence and calls it for async stack traces.
// Upstream: workerd should make createTask a no-op, not throw
const CONSOLE_CREATE_TASK_POLYFILL =
	"try{console.createTask('_')}catch(_e){console.createTask=function(){return{run:function(f){return f()}}}};\n";

export type PayloadWorkerdCompatOptions = {
	/**
	 * Names of Vite environments running on workerd. These receive
	 * `node:*` → `unenv` resolution, undici runtime-feature shims, and
	 * `import.meta.url` guards. Defaults to `["ssr", "rsc"]`.
	 */
	serverEnvs?: string[];

	/**
	 * Environments that load React (used for the `console.createTask`
	 * polyfill). Pass `false` to disable the polyfill (workers that don't
	 * bundle React). Defaults to `serverEnvs`.
	 */
	reactEnv?: string | string[] | false;
};

function prependCreateTaskPolyfill(code: string): string {
	return CONSOLE_CREATE_TASK_POLYFILL + code;
}

function needsCreateTaskPolyfill(code: string, id: string): boolean {
	return id.includes("react") && code.includes("console.createTask");
}

/**
 * Wrap `detectRuntimeFeatureByExportedProperty` in a try-catch. Its lazy
 * loader calls `require('node:X')`, which Rolldown converts to a
 * void-returning ESM initializer — reading a property off the resulting
 * `undefined` throws a TypeError. Caught, detection returns false and undici
 * falls back to its no-op stub
 */
function guardUndiciFeatureDetection(code: string, id: string): string {
	return editModule(code, id, (edit) => ({
		FunctionDeclaration({ id: name, params, body }) {
			if (
				name?.name !== "detectRuntimeFeatureByExportedProperty" ||
				params.length !== 2 ||
				!body
			) {
				return;
			}

			edit({
				start: body.start,
				end: body.end,
				text: `{ try ${code.slice(body.start, body.end)} catch { return false } }`,
			});
		},
	}));
}

/**
 * In workerd, bundled asset modules may see `import.meta.url` as undefined.
 * Add a fallback so module init doesn't crash
 */
function isImportMetaUrl(node: ESTree.Expression | ESTree.SpreadElement) {
	return (
		node.type === "MemberExpression" &&
		!node.computed &&
		node.object.type === "MetaProperty" &&
		node.object.meta.name === "import" &&
		node.object.property.name === "meta" &&
		node.property.type === "Identifier" &&
		node.property.name === "url"
	);
}

function guardImportMetaUrl(code: string, id: string): string {
	return editModule(code, id, (edit) => ({
		CallExpression({ callee, arguments: args }) {
			const [arg] = args;

			if (
				callee.type !== "Identifier" ||
				(callee.name !== "fileURLToPath" && callee.name !== "createRequire") ||
				args.length !== 1 ||
				!arg ||
				!isImportMetaUrl(arg)
			) {
				return;
			}

			edit({
				start: arg.start,
				end: arg.end,
				text: 'import.meta.url ?? "file:///"',
			});
		},
	}));
}

export function payloadWorkerdCompat(
	options: PayloadWorkerdCompatOptions = {},
): Plugin {
	const { serverEnvs = ["ssr", "rsc"], reactEnv = serverEnvs } = options;
	const serverEnvSet = new Set(serverEnvs);

	// Every one: rsc and ssr share one workerd isolate, so whichever React
	// copy evaluates first meets the throwing console.createTask
	const reactEnvSet = new Set(reactEnv === false ? [] : [reactEnv].flat());

	return {
		name: "vite-plugin-payload:workerd-compat",

		configEnvironment(name) {
			if (!reactEnvSet.has(name)) {
				return;
			}

			return {
				optimizeDeps: {
					rolldownOptions: {
						plugins: [
							{
								name: "payload-workerd-console-createtask",
								transform(code, id) {
									if (needsCreateTaskPolyfill(code, id)) {
										return {
											code: prependCreateTaskPolyfill(code),
											map: null, // oxlint-disable-line unicorn/no-null -- Rollup's no-sourcemap value
										};
									}
								},
							},
						],
					},
				},
			} satisfies EnvironmentOptions;
		},

		resolveId: {
			async handler(id, importer) {
				const envName = this.environment?.name;

				if (!envName || !serverEnvSet.has(envName)) {
					return;
				}

				if (!id.startsWith("node:")) {
					return;
				}

				const moduleName = id.slice(5);

				try {
					return await this.resolve(`unenv/node/${moduleName}`, importer, {
						skipSelf: true,
					});
				} catch (err) {
					// unenv doesn't ship a shim for every node builtin. Fall through
					// to Vite's own resolution rather than failing the build
					logger.trace(`no unenv shim for ${id}`, err);

					return;
				}
			},
		},

		transform: {
			handler(code, id) {
				const envName = this.environment?.name;

				if (!envName || !serverEnvSet.has(envName)) {
					return;
				}

				const needsCreateTask =
					reactEnvSet.has(envName) && needsCreateTaskPolyfill(code, id);
				const needsUndici =
					id.includes("node_modules") &&
					id.includes("undici") &&
					id.includes("runtime-features");
				const needsMetaUrl =
					code.includes("fileURLToPath(import.meta.url)") ||
					code.includes("createRequire(import.meta.url)");

				if (!needsCreateTask && !needsUndici && !needsMetaUrl) {
					return;
				}

				const withPolyfill = needsCreateTask
					? prependCreateTaskPolyfill(code)
					: code;

				const withUndici = needsUndici
					? guardUndiciFeatureDetection(withPolyfill, id)
					: withPolyfill;

				const result = needsMetaUrl
					? guardImportMetaUrl(withUndici, id)
					: withUndici;

				if (result !== code) {
					return { code: result, map: null }; // oxlint-disable-line unicorn/no-null -- Rollup's no-sourcemap value
				}

				return;
			},
		},
	};
}
