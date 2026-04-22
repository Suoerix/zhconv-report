/**
 * parser.ts — Wikitext conversion rule extractor
 *
 * Extracts zh-variant conversion rules from three sources:
 *   1. Inline  -{…}-  blocks (with optional flags)
 *   2. {{NoteTA}} / {{NoteTA-lite}} templates
 *   3. {{Lan}} templates
 */

import type {TemplateNames} from './api.js';

/* ------------------------------------------------------------------ */
/*  Public types                                                      */
/* ------------------------------------------------------------------ */

export interface ConversionRule {
	/** Where the rule was found */
	source: 'inline' | 'noteta' | 'lan';
	/** Bidirectional (多向) or unidirectional (单向) */
	type: 'bidirectional' | 'unidirectional';
	/** Flag character if any (H, A, T, D, -) */
	flag?: string;
	/** variant-code → display text */
	variants: Map<string, string>;
	/** Source text for unidirectional rules */
	from?: string;
	/** 1-indexed line number in wikitext */
	line: number;
	/** 1-indexed column in wikitext */
	col: number;
	/** Raw excerpt of the rule (capped length) */
	excerpt: string;
}

const MAX_EXCERPT = 120;

/* ------------------------------------------------------------------ */
/*  Variant code sets                                                 */
/* ------------------------------------------------------------------ */

const ALL_VARIANT_CODES = new Set([
	'zh', 'zh-hans', 'zh-hant',
	'zh-cn', 'zh-tw', 'zh-hk', 'zh-mo', 'zh-sg', 'zh-my',
]);

/* ------------------------------------------------------------------ */
/*  Position helpers                                                  */
/* ------------------------------------------------------------------ */

/** Pre-compute a line-start offset table for fast (line, col) lookup. */
function buildLineStarts(text: string): number[] {
	const starts = [0];
	for (let i = 0; i < text.length; i++) {
		if (text[i] === '\n') {
			starts.push(i + 1);
		}
	}
	return starts;
}

function offsetToLineCol(lineStarts: number[], offset: number): [number, number] {
	// Binary search for the line
	let lo = 0;
	let hi = lineStarts.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (lineStarts[mid]! <= offset) {
			lo = mid;
		} else {
			hi = mid - 1;
		}
	}
	return [lo + 1, offset - lineStarts[lo]! + 1];
}

/* ------------------------------------------------------------------ */
/*  Inline  -{…}-  extraction                                        */
/* ------------------------------------------------------------------ */

/**
 * Find all top-level  -{…}-  blocks, handling nesting.
 * Returns array of [startOffset, inner-content] pairs.
 */
function findConvBlocks(text: string): [number, string][] {
	const results: [number, string][] = [];
	let i = 0;
	while (i < text.length - 1) {
		const open = text.indexOf('-{', i);
		if (open === -1) {
			break;
		}
		let depth = 1;
		let j = open + 2;
		while (j < text.length - 1 && depth > 0) {
			if (text[j] === '-' && text[j + 1] === '{') {
				depth++;
				j += 2;
			} else if (text[j] === '}' && text[j + 1] === '-') {
				depth--;
				if (depth === 0) {
					break;
				}
				j += 2;
			} else {
				j++;
			}
		}
		if (depth === 0) {
			results.push([open, text.slice(open + 2, j)]);
			i = j + 2;
		} else {
			// Unclosed block — skip
			i = open + 2;
		}
	}
	return results;
}

/**
 * Parse the inner content of a  -{…}-  block into a ConversionRule (or null
 * if it is a "no-convert" or "display-selection" form).
 */
function parseConvBlock(inner: string, offset: number, lineStarts: number[]): ConversionRule | null {
	let body = inner;
	let flag: string | undefined;

	// Check for flag:  -{FLAG|body}-
	const pipeIdx = inner.indexOf('|');
	if (pipeIdx !== -1) {
		const maybeFlagPart = inner.slice(0, pipeIdx).trim();
		// Flags are single chars: H, A, T, D, -   or display-selection codes like "zh;zh-hans"
		if (/^[HATD-]$/u.test(maybeFlagPart)) {
			flag = maybeFlagPart;
			body = inner.slice(pipeIdx + 1);
		} else if (/^(zh(-\w+)?)(;zh(-\w+)?)*$/u.test(maybeFlagPart)) {
			// Display-selection form  -{zh;zh-hans;zh-hant|text}-  → skip
			return null;
		} else {
			// Unknown flag area — try to parse as rule anyway (no flag)
			body = inner;
		}
	}

	// "No-convert" form: no colon and no semicolon → plain text
	if (!body.includes(':')) {
		return null;
	}

	const [line, col] = offsetToLineCol(lineStarts, offset);
	const excerpt = inner.slice(0, MAX_EXCERPT);

	return parseRuleBody(body, 'inline', flag, line, col, excerpt);
}

/* ------------------------------------------------------------------ */
/*  Rule body parser (shared by inline and NoteTA)                    */
/* ------------------------------------------------------------------ */

function parseRuleBody(
	body: string,
	source: 'inline' | 'noteta' | 'lan',
	flag: string | undefined,
	line: number,
	col: number,
	excerpt: string,
): ConversionRule | null {
	const variants = new Map<string, string>();
	let isUnidirectional = false;
	let fromText: string | undefined;

	// Split by `;`  but be careful with nesting
	const parts = splitSemicolon(body);

	for (const part of parts) {
		const trimmed = part.trim();
		if (!trimmed) {
			continue;
		}

		// Unidirectional:  source=>zh-xx:target
		const arrowIdx = trimmed.indexOf('=>');
		if (arrowIdx !== -1) {
			isUnidirectional = true;
			fromText = trimmed.slice(0, arrowIdx).trim();
			const rest = trimmed.slice(arrowIdx + 2);
			const colonIdx = rest.indexOf(':');
			if (colonIdx !== -1) {
				const code = rest.slice(0, colonIdx).trim();
				const text = rest.slice(colonIdx + 1).trim();
				if (ALL_VARIANT_CODES.has(code)) {
					variants.set(code, text);
				}
			}
		} else {
			// Bidirectional:  zh-xx:text
			const colonIdx = trimmed.indexOf(':');
			if (colonIdx !== -1) {
				const code = trimmed.slice(0, colonIdx).trim();
				const text = trimmed.slice(colonIdx + 1).trim();
				if (ALL_VARIANT_CODES.has(code)) {
					variants.set(code, text);
				}
			}
		}
	}

	if (variants.size === 0) {
		return null;
	}

	return {
		source,
		type: isUnidirectional ? 'unidirectional' : 'bidirectional',
		flag,
		variants,
		from: fromText,
		line,
		col,
		excerpt,
	};
}

/**
 * Split a rule body by `;`, but ignore semicolons inside nested  -{…}-
 * or  {{…}}  or  [[…]]  blocks.
 */
function splitSemicolon(body: string): string[] {
	const parts: string[] = [];
	let current = '';
	let depth = 0;  // tracks  -{  }}  [[  nesting generically
	let i = 0;
	while (i < body.length) {
		const ch = body[i]!;
		if (ch === '-' && body[i + 1] === '{') {
			depth++;
			current += '-{';
			i += 2;
		} else if (ch === '}' && body[i + 1] === '-') {
			depth--;
			current += '}-';
			i += 2;
		} else if (ch === '{' && body[i + 1] === '{') {
			depth++;
			current += '{{';
			i += 2;
		} else if (ch === '}' && body[i + 1] === '}') {
			depth = Math.max(0, depth - 1);
			current += '}}';
			i += 2;
		} else if (ch === '[' && body[i + 1] === '[') {
			depth++;
			current += '[[';
			i += 2;
		} else if (ch === ']' && body[i + 1] === ']') {
			depth = Math.max(0, depth - 1);
			current += ']]';
			i += 2;
		} else if (ch === ';' && depth === 0) {
			parts.push(current);
			current = '';
			i++;
		} else {
			current += ch;
			i++;
		}
	}
	if (current.trim()) {
		parts.push(current);
	}
	return parts;
}

/* ------------------------------------------------------------------ */
/*  Template extraction                                               */
/* ------------------------------------------------------------------ */

/**
 * Find template invocations by name (case-insensitive first char, supports
 * redirect names).  Returns [startOffset, params-string] pairs.
 */
function findTemplates(text: string, names: Set<string>): [number, string][] {
	const results: [number, string][] = [];
	// Build a single regex that matches any of the names
	if (names.size === 0) {
		return results;
	}

	let i = 0;
	while (i < text.length - 1) {
		const open = text.indexOf('{{', i);
		if (open === -1) {
			break;
		}

		// Find matching close, tracking depth
		let depth = 1;
		let j = open + 2;
		while (j < text.length - 1 && depth > 0) {
			if (text[j] === '{' && text[j + 1] === '{') {
				depth++;
				j += 2;
			} else if (text[j] === '}' && text[j + 1] === '}') {
				depth--;
				if (depth === 0) {
					break;
				}
				j += 2;
			} else {
				j++;
			}
		}

		if (depth === 0) {
			const inner = text.slice(open + 2, j);
			// First part before | or }} is the template name
			const firstPipe = inner.indexOf('|');
			const rawName = (firstPipe === -1 ? inner : inner.slice(0, firstPipe)).trim();

			// Normalise: strip "Template:" prefix, collapse whitespace
			const normName = rawName
				.replace(/^(?:Template|模板|样板)\s*:\s*/iu, '')
				.replace(/_/g, ' ')
				.trim();

			// Case-insensitive match: lower-case first char
			const normLower = normName.charAt(0).toLowerCase() + normName.slice(1);

			if (names.has(normName) || names.has(normLower)) {
				const paramsStr = firstPipe === -1 ? '' : inner.slice(firstPipe + 1);
				results.push([open, paramsStr]);
			}

			i = j + 2;
		} else {
			i = open + 2;
		}
	}
	return results;
}

/**
 * Split template parameters by `|`, respecting nested {{…}}, [[…]], -{…}-.
 * Returns array of "key = value" strings.
 */
function splitTemplateParams(paramsStr: string): string[] {
	const params: string[] = [];
	let current = '';
	let depth = 0;
	let i = 0;
	while (i < paramsStr.length) {
		const ch = paramsStr[i]!;
		if (ch === '{' && paramsStr[i + 1] === '{') {
			depth++;
			current += '{{';
			i += 2;
		} else if (ch === '}' && paramsStr[i + 1] === '}') {
			depth = Math.max(0, depth - 1);
			current += '}}';
			i += 2;
		} else if (ch === '[' && paramsStr[i + 1] === '[') {
			depth++;
			current += '[[';
			i += 2;
		} else if (ch === ']' && paramsStr[i + 1] === ']') {
			depth = Math.max(0, depth - 1);
			current += ']]';
			i += 2;
		} else if (ch === '-' && paramsStr[i + 1] === '{') {
			depth++;
			current += '-{';
			i += 2;
		} else if (ch === '}' && paramsStr[i + 1] === '-') {
			depth = Math.max(0, depth - 1);
			current += '}-';
			i += 2;
		} else if (ch === '|' && depth === 0) {
			params.push(current);
			current = '';
			i++;
		} else {
			current += ch;
			i++;
		}
	}
	if (current) {
		params.push(current);
	}
	return params;
}

/* ------------------------------------------------------------------ */
/*  NoteTA / NoteTA-lite                                              */
/* ------------------------------------------------------------------ */

function extractNoteTA(
	text: string,
	names: Set<string>,
	lineStarts: number[],
): ConversionRule[] {
	const rules: ConversionRule[] = [];
	for (const [offset, paramsStr] of findTemplates(text, names)) {
		const [line, col] = offsetToLineCol(lineStarts, offset);
		const params = splitTemplateParams(paramsStr);

		for (const param of params) {
			const eqIdx = param.indexOf('=');
			if (eqIdx === -1) {
				continue;
			}
			const key = param.slice(0, eqIdx).trim();
			const value = param.slice(eqIdx + 1).trim();

			// Skip G (group) parameters
			if (/^G\d*$/iu.test(key)) {
				continue;
			}

			// T (title) or numeric params contain conversion rules
			if (/^(?:T|\d+)$/u.test(key) && value) {
				const rule = parseRuleBody(value, 'noteta', key === 'T' ? 'T' : 'H', line, col, value.slice(0, MAX_EXCERPT));
				if (rule) {
					rules.push(rule);
				}
			}
		}
	}
	return rules;
}

/* ------------------------------------------------------------------ */
/*  Lan template                                                      */
/* ------------------------------------------------------------------ */

function extractLan(
	text: string,
	names: Set<string>,
	lineStarts: number[],
): ConversionRule[] {
	const rules: ConversionRule[] = [];
	for (const [offset, paramsStr] of findTemplates(text, names)) {
		const [line, col] = offsetToLineCol(lineStarts, offset);
		const variants = new Map<string, string>();
		const params = splitTemplateParams(paramsStr);

		for (const param of params) {
			const eqIdx = param.indexOf('=');
			if (eqIdx === -1) {
				continue;
			}
			const key = param.slice(0, eqIdx).trim();
			const value = param.slice(eqIdx + 1).trim();
			if (ALL_VARIANT_CODES.has(key) && value) {
				variants.set(key, value);
			}
		}

		if (variants.size > 0) {
			rules.push({
				source: 'lan',
				type: 'bidirectional',
				variants,
				line,
				col,
				excerpt: paramsStr.slice(0, MAX_EXCERPT),
			});
		}
	}
	return rules;
}

/* ------------------------------------------------------------------ */
/*  Public API                                                        */
/* ------------------------------------------------------------------ */

/**
 * Extract all conversion rules from a wikitext page.
 */
export function extractRules(
	wikitext: string,
	templateNames: TemplateNames,
): ConversionRule[] {
	const rules: ConversionRule[] = [];
	const lineStarts = buildLineStarts(wikitext);

	// 1. Inline  -{…}-
	for (const [offset, inner] of findConvBlocks(wikitext)) {
		const rule = parseConvBlock(inner, offset, lineStarts);
		if (rule) {
			rules.push(rule);
		}
	}

	// 2. NoteTA / NoteTA-lite
	rules.push(...extractNoteTA(wikitext, templateNames.noteTA, lineStarts));

	// 3. Lan
	rules.push(...extractLan(wikitext, templateNames.lan, lineStarts));

	return rules;
}
