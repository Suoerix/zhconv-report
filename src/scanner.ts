/**
 * scanner.ts — XML dump streaming scanner
 *
 * Reads bz2-compressed XML dump files, extracts conversion rules from
 * each article page, checks for character errors, and collects results.
 */

import type {CharsetData} from './charsets.js';
import type {TemplateNames} from './api.js';
import type {ConvError} from './checker.js';
import {extractRules} from './parser.js';
import {checkRule} from './checker.js';
import {getXmlStream, isArticle, refreshStdout, green, red} from './util.js';

/* ------------------------------------------------------------------ */
/*  Public types                                                      */
/* ------------------------------------------------------------------ */

export interface ScanStats {
	total: number;
	scanned: number;
	withErrors: number;
	errorCount: number;
}

/* ------------------------------------------------------------------ */
/*  Quick-skip heuristic                                              */
/* ------------------------------------------------------------------ */

/**
 * Fast pre-check: does the page likely contain conversion rules?
 * Avoids running the full parser on pages that clearly have none.
 */
function mayHaveRules(text: string, templateNames: TemplateNames): boolean {
	if (text.includes('-{')) {
		return true;
	}
	// Check for template names — just a rough indexOf for speed
	for (const name of templateNames.noteTA) {
		if (text.includes(name)) {
			return true;
		}
	}
	for (const name of templateNames.lan) {
		if (text.includes(name)) {
			return true;
		}
	}
	return false;
}

/* ------------------------------------------------------------------ */
/*  Scanner                                                           */
/* ------------------------------------------------------------------ */

/**
 * Scan a single XML dump file and collect all conversion errors.
 */
export function scan(
	dumpFile: string,
	charsets: CharsetData,
	templateNames: TemplateNames,
): Promise<{errors: Map<string, ConvError[]>; stats: ScanStats}> {
	return new Promise((resolve, reject) => {
		const allErrors = new Map<string, ConvError[]>();
		const stats: ScanStats = {total: 0, scanned: 0, withErrors: 0, errorCount: 0};

		console.time('scan');
		const stream = getXmlStream(dumpFile);

		stream.on('endElement: page', ({title, ns, revision: {model, text: {$text}}}) => {
			if (!isArticle($text, ns, model)) {
				return;
			}
			stats.total++;
			refreshStdout(`${stats.total} ${title}`);

			if (!mayHaveRules($text, templateNames)) {
				return;
			}

			stats.scanned++;

			try {
				const rules = extractRules($text, templateNames);
				const pageErrors: ConvError[] = [];

				for (const rule of rules) {
					const errs = checkRule(rule, charsets, title);
					pageErrors.push(...errs);
				}

				if (pageErrors.length > 0) {
					stats.withErrors++;
					stats.errorCount += pageErrors.length;
					allErrors.set(title, pageErrors);
				}
			} catch (e) {
				console.error(red(`\nError processing ${title}:`), e);
			}
		});

		stream.on('end', () => {
			console.log();
			console.timeEnd('scan');
			console.log(green(
				`Scanned ${stats.scanned} / ${stats.total} pages, ` +
				`${stats.withErrors} pages with ${stats.errorCount} errors`,
			));
			resolve({errors: allErrors, stats});
		});

		(stream as any).on('error', (e: Error) => {
			reject(e);
		});
	});
}
