/**
 * checker.ts — Simplified/Traditional character error detector
 */

import type {CharsetData} from './charsets.js';
import type {ConversionRule} from './parser.js';
import {cleanVariantText} from './cleaner.js';

/* ------------------------------------------------------------------ */
/*  Public types                                                      */
/* ------------------------------------------------------------------ */

export interface ConvError {
	/** Page title */
	page: string;
	/** Where the rule came from */
	source: 'inline' | 'noteta' | 'lan';
	/** Error classification */
	errorType: 'hans-has-hant' | 'hant-has-hans';
	/** The variant code that contained the wrong character */
	variantCode: string;
	/** The full text of that variant */
	text: string;
	/** The specific offending characters */
	chars: string[];
	/** 1-indexed line */
	line: number;
	/** 1-indexed col */
	col: number;
	/** Raw excerpt */
	excerpt: string;
}

/* ------------------------------------------------------------------ */
/*  Variant code classification                                       */
/* ------------------------------------------------------------------ */

const HANS_VARIANTS = new Set(['zh-hans', 'zh-cn', 'zh-sg', 'zh-my']);
const HANT_VARIANTS = new Set(['zh-hant', 'zh-tw', 'zh-hk', 'zh-mo']);

/* ------------------------------------------------------------------ */
/*  Checker                                                           */
/* ------------------------------------------------------------------ */

/**
 * Check a single ConversionRule for wrong-script characters.
 */
export function checkRule(
	rule: ConversionRule,
	charsets: CharsetData,
	page: string,
): ConvError[] {
	const errors: ConvError[] = [];

	for (const [code, text] of rule.variants) {
		// Clean markup before checking (strip comments, link targets, etc.)
		const cleaned = cleanVariantText(text);

		if (HANS_VARIANTS.has(code)) {
			// Simplified variant should NOT contain Traditional-exclusive chars
			const bad = findChars(cleaned, charsets.hantChars);
			if (bad.length > 0) {
				errors.push({
					page,
					source: rule.source,
					errorType: 'hans-has-hant',
					variantCode: code,
					text,
					chars: bad,
					line: rule.line,
					col: rule.col,
					excerpt: rule.excerpt,
				});
			}
		}

		if (HANT_VARIANTS.has(code)) {
			// Traditional variant should NOT contain Simplified-exclusive chars
			const bad = findChars(cleaned, charsets.hansChars);
			if (bad.length > 0) {
				errors.push({
					page,
					source: rule.source,
					errorType: 'hant-has-hans',
					variantCode: code,
					text,
					chars: bad,
					line: rule.line,
					col: rule.col,
					excerpt: rule.excerpt,
				});
			}
		}
	}

	return errors;
}

/**
 * Return de-duplicated list of characters in `text` that belong to `charSet`.
 */
function findChars(text: string, charSet: Set<string>): string[] {
	const found = new Set<string>();
	for (const ch of text) {
		if (charSet.has(ch)) {
			found.add(ch);
		}
	}
	return [...found];
}
