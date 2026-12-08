import { parseSync, Visitor, type VisitorObject } from "vite";
import { logger } from "./logger.ts";

export type SourceEdit = {
	start: number;
	end: number;
	text: string;
};

function langForId(id: string) {
	const file = id.replace(/\?.*$/s, "");

	if (file.endsWith(".tsx")) {
		return "tsx";
	}

	if (/\.[cm]?ts$/.test(file)) {
		return "ts";
	}

	return file.endsWith(".jsx") ? "jsx" : "js";
}

/**
 * Replaces the source spans the visitor reports and leaves the rest of the
 * module as it was
 */
export function editModule(
	code: string,
	id: string,
	createVisitor: (edit: (edit: SourceEdit) => void) => VisitorObject,
) {
	const { program, errors } = parseSync(id, code, { lang: langForId(id) });

	if (errors.length > 0) {
		// Vite reports the syntax error itself when it parses the module
		logger.warn(`${id} did not parse; its patches are skipped`, errors);

		return code;
	}

	const edits: SourceEdit[] = [];
	new Visitor(createVisitor((edit) => edits.push(edit))).visit(program);

	let out = code;

	// Spliced from the end so each edit's offsets still point into `code`
	for (const { start, end, text } of edits.toSorted(
		(a, b) => b.start - a.start,
	)) {
		out = `${out.slice(0, start)}${text}${out.slice(end)}`;
	}

	return out;
}
