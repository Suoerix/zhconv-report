/**
 * charsets.ts — OpenCC dictionary parser
 *
 * Builds character sets from OpenCC plain-text dictionaries so that we can
 * tell whether a character is "exclusively Simplified" or "exclusively
 * Traditional".  Characters that are valid in both scripts (繁简同形字) are
 * excluded from both sets.
 */

import fs from 'fs';
import path from 'path';

/* ------------------------------------------------------------------ */
/*  Public types                                                      */
/* ------------------------------------------------------------------ */

export interface CharsetData {
	/** Characters that are exclusive to Traditional — should NOT appear in hans rules */
	hantChars: Set<string>;
	/** Characters that are exclusive to Simplified — should NOT appear in hant rules */
	hansChars: Set<string>;
}

/* ------------------------------------------------------------------ */
/*  Dictionary parser                                                 */
/* ------------------------------------------------------------------ */

/**
 * Parse an OpenCC character-level dictionary file.
 * Format: `key\tvalue1 value2 ...`   (lines starting with `#` are comments)
 *
 * @returns a Map  key → values[]
 */
function parseDictFile(filePath: string): Map<string, string[]> {
	const map = new Map<string, string[]>();
	const content = fs.readFileSync(filePath, 'utf8');
	for (const line of content.split('\n')) {
		const trimmed = line.replace(/\r$/, '');
		if (!trimmed || trimmed.startsWith('#')) {
			continue;
		}
		const tabIdx = trimmed.indexOf('\t');
		if (tabIdx === -1) {
			continue;
		}
		const key = trimmed.slice(0, tabIdx);
		const values = trimmed.slice(tabIdx + 1).split(' ').filter(Boolean);
		map.set(key, values);
	}
	return map;
}

/* ------------------------------------------------------------------ */
/*  Main loader                                                       */
/* ------------------------------------------------------------------ */

/**
 * Load OpenCC character-level dictionaries and build charset lookup sets.
 *
 * @param dictDir  Absolute path to the directory containing OpenCC TXT
 *                 dictionary files (STCharacters.txt, TSCharacters.txt …).
 */
export function loadCharsets(dictDir: string): CharsetData {
	const stPath = path.join(dictDir, 'STCharacters.txt');
	const tsPath = path.join(dictDir, 'TSCharacters.txt');

	const stMap = parseDictFile(stPath);   // Simplified → Traditional[]
	const tsMap = parseDictFile(tsPath);   // Traditional → Simplified[]

	// ------------------------------------------------------------------
	// hansChars: chars that are exclusive to Simplified Chinese.
	//
	// Start with ALL keys of ST (every Simplified char that has a
	// Traditional counterpart).  Then *remove* any char whose ST value
	// list contains itself — that means the character is also valid in
	// Traditional (e.g.  万 → 萬 万  ⇒  万 is valid in both scripts).
	// ------------------------------------------------------------------
	const hansChars = new Set<string>();
	for (const [key, values] of stMap) {
		if (!values.includes(key)) {
			hansChars.add(key);
		}
	}

	// ------------------------------------------------------------------
	// hantChars: chars that are exclusive to Traditional Chinese.
	//
	// Same logic but mirrored: keys of TS where the value list does NOT
	// contain the key itself.
	// ------------------------------------------------------------------
	const hantChars = new Set<string>();
	for (const [key, values] of tsMap) {
		if (!values.includes(key)) {
			hantChars.add(key);
		}
	}

	console.log(
		`Charsets loaded: ${hansChars.size} exclusive-hans, ${hantChars.size} exclusive-hant`,
	);

	return {hantChars, hansChars};
}
