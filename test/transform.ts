import type { Plugin } from "vite";

export function callTransform(
	plugin: Plugin,
	env: string,
	code: string,
	id: string,
) {
	const hook = plugin.transform;

	if (typeof hook !== "function" && typeof hook?.handler !== "function") {
		throw new TypeError("expected plugin.transform to expose a handler");
	}

	const handler = typeof hook === "function" ? hook : hook.handler;
	const ctx = { environment: { name: env } };
	const meta = { moduleType: "js" };

	return handler.call(ctx as never, code, id, meta as never);
}

// Narrows a Vite transform result to its emitted code without casting
function hasCode(value: unknown): value is { code: string } {
	return (
		typeof value === "object" &&
		value !== null &&
		"code" in value &&
		typeof value.code === "string"
	);
}

export function transformedCode(result: unknown): string {
	if (typeof result === "string") {
		return result;
	}
	if (hasCode(result)) {
		return result.code;
	}
	throw new Error(
		`expected the transform to emit code, got ${JSON.stringify(result)}`,
	);
}
