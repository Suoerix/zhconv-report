/**
 * cleaner.ts — Sanitize variant text before character checking
 *
 * Strips portions of wikitext that should not be checked:
 *   - HTML comments  <!-- ... -->
 *   - Link targets in piped links  [[target|display]] → display
 *   - Filenames in file links  [[File:name.png|opts|caption]] → caption
 *   - Template names and parameter names  {{Name|key=val}} → val
 */

/* ------------------------------------------------------------------ */
/*  Bracket matching                                                  */
/* ------------------------------------------------------------------ */

/** Find the position of the closing bracket, respecting nesting. Returns -1 if not found. */
function findClose(text: string, start: number, open: string, close: string): number {
	let depth = 1;
	let i = start;
	while (i < text.length && depth > 0) {
		if (text.startsWith(open, i)) {
			depth++;
			i += open.length;
		} else if (text.startsWith(close, i)) {
			depth--;
			if (depth === 0) {
				return i;
			}
			i += close.length;
		} else {
			i++;
		}
	}
	return -1;
}

/** Split by `|` at the top level only (skip nested [[ ]], {{ }}, -{ }-). */
function splitTopPipe(inner: string): string[] {
	const parts: string[] = [];
	let cur = '';
	let depth = 0;
	for (let i = 0; i < inner.length; i++) {
		const c = inner[i]!;
		if ((c === '[' && inner[i + 1] === '[') ||
			(c === '{' && inner[i + 1] === '{') ||
			(c === '-' && inner[i + 1] === '{')) {
			depth++;
			cur += c + inner[i + 1];
			i++;
		} else if ((c === ']' && inner[i + 1] === ']') ||
			(c === '}' && inner[i + 1] === '}') ||
			(c === '}' && inner[i + 1] === '-')) {
			depth = Math.max(0, depth - 1);
			cur += c + inner[i + 1];
			i++;
		} else if (c === '|' && depth === 0) {
			parts.push(cur);
			cur = '';
		} else {
			cur += c;
		}
	}
	parts.push(cur);
	return parts;
}

/* ------------------------------------------------------------------ */
/*  File link detection                                               */
/* ------------------------------------------------------------------ */

const FILE_NS = /^(?:File|Image|文件|图像|圖像|档案|檔案)\s*:/iu;
const FILE_OPT = /^(?:thumb(?:nail)?|frame(?:less)?|border|(?:up)?right|left|center|none|baseline|sub|super|top|text-top|middle|bottom|text-bottom|\d+(?:x\d+)?px|upright(?:=[\d.]*)?|link=.*|alt=.*|lang=.*|class=.*|page=.*)$/iu;

/* ------------------------------------------------------------------ */
/*  Main processor                                                    */
/* ------------------------------------------------------------------ */

/**
 * Walk through wikitext markup and return only the "checkable" text
 * (i.e. the parts that would actually be displayed to the reader).
 */
function processMarkup(text: string): string {
	let result = '';
	let i = 0;

	while (i < text.length) {
		// --- Wikilink [[...]] ---
		if (text[i] === '[' && text[i + 1] === '[') {
			const close = findClose(text, i + 2, '[[', ']]');
			if (close === -1) {
				result += text[i];
				i++;
				continue;
			}
			const inner = text.slice(i + 2, close);
			result += processWikilink(inner);
			i = close + 2;
			continue;
		}

		// --- Template {{...}} ---
		if (text[i] === '{' && text[i + 1] === '{') {
			const close = findClose(text, i + 2, '{{', '}}');
			if (close === -1) {
				result += text[i];
				i++;
				continue;
			}
			const inner = text.slice(i + 2, close);
			result += processTemplate(inner);
			i = close + 2;
			continue;
		}

		result += text[i];
		i++;
	}

	return result;
}

/** Process a wikilink's inner content → return only checkable text. */
function processWikilink(inner: string): string {
	// File / Image link
	if (FILE_NS.test(inner)) {
		return processFileLink(inner);
	}

	// Piped link: [[target|display]] → check display only
	const parts = splitTopPipe(inner);
	if (parts.length >= 2) {
		// Recursively process the display part (it may contain templates)
		return processMarkup(parts[parts.length - 1]!);
	}

	// Plain link: [[target]] → check target (it is displayed)
	return processMarkup(inner);
}

/** Process a file link → return only caption text. */
function processFileLink(inner: string): string {
	const parts = splitTopPipe(inner);
	// parts[0] = "File:name.ext" — skip
	// remaining: options and caption
	const checkable: string[] = [];
	for (let idx = 1; idx < parts.length; idx++) {
		const part = parts[idx]!.trim();
		if (!FILE_OPT.test(part)) {
			// Likely caption — recursively process it
			checkable.push(processMarkup(part));
		}
	}
	return checkable.join(' ');
}

/** Process a template's inner content → return only param values. */
function processTemplate(inner: string): string {
	const parts = splitTopPipe(inner);
	// parts[0] = template name — skip
	const values: string[] = [];
	for (let idx = 1; idx < parts.length; idx++) {
		const param = parts[idx]!;
		const eqIdx = param.indexOf('=');
		if (eqIdx !== -1) {
			// Named param: key=value → check value only
			values.push(processMarkup(param.slice(eqIdx + 1)));
		} else {
			// Positional param → check value
			values.push(processMarkup(param));
		}
	}
	return values.join(' ');
}

/* ------------------------------------------------------------------ */
/*  Public API                                                        */
/* ------------------------------------------------------------------ */

/**
 * Clean a variant text value before character checking.
 * Returns only the "displayed" portions of the text.
 */
export function cleanVariantText(text: string): string {
	// 1. Remove HTML comments
	let cleaned = text.replace(/<!--[\s\S]*?-->/g, '');

	// 2. Process wiki markup (links, templates)
	cleaned = processMarkup(cleaned);

	return cleaned;
}
