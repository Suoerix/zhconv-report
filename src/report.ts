/**
 * report.ts — Static HTML report generator
 *
 * Generates report data files (JS) and HTML pages following the same
 * pattern as lint-wiki-dumps.
 */

import fs from 'fs';
import path from 'path';
import {mkdir, writeDataFile, getTimestamp, getPageHash} from './util.js';
import type {ConvError} from './checker.js';

/* ------------------------------------------------------------------ */
/*  Types                                                             */
/* ------------------------------------------------------------------ */

/** Summary row: [errorType, pageCount] */
type SummaryRow = [string, number];

/** Error row for per-type listing: [page, line, col, variantCode, text, chars, excerpt] */
type TypeRow = [string, number, number, string, string, string, string];

/** Error row for per-page listing: [errorType, variantCode, line, col, text, chars, excerpt] */
type PageRow = [string, string, number, number, string, string, string];

/* ------------------------------------------------------------------ */
/*  Report generator                                                  */
/* ------------------------------------------------------------------ */

const BATCH_SIZE = 200;
const LANG = 'zh';

export function generateReport(
	errors: Map<string, ConvError[]>,
	outDir?: string,
): void {
	const defaultOutDir = path.join(__dirname, '..', 'reports');
	const reportDir = outDir ?? defaultOutDir;
	const dataDir = path.join(reportDir, 'data');
	const siteDir = path.join(dataDir, LANG);

	mkdir(dataDir);
	mkdir(siteDir, true);
	mkdir(path.join(siteDir, 'pages'));

	const timestamp = getTimestamp(new Date());

	// ------- Per-page data files -------
	for (const [page, pageErrors] of errors) {
		const rows: PageRow[] = pageErrors.map(e => [
			e.errorType,
			e.variantCode,
			e.line,
			e.col,
			e.text,
			e.chars.join(''),
			e.excerpt,
		]);
		const hashPath = getPageHash(LANG, page);
		const dir = path.dirname(path.join(dataDir, hashPath));
		mkdir(dir);
		writeDataFile(path.join(dataDir, `${hashPath}.js`), rows, timestamp);
	}

	// ------- Aggregate by error type -------
	const byType = new Map<string, TypeRow[]>();
	for (const [page, pageErrors] of errors) {
		// De-dup: only record first error per type per page
		const seen = new Set<string>();
		for (const e of pageErrors) {
			const key = e.errorType;
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			if (!byType.has(key)) {
				byType.set(key, []);
			}
			byType.get(key)!.push([
				page, e.line, e.col, e.variantCode,
				e.text, e.chars.join(''), e.excerpt,
			]);
		}
	}

	// Write per-type batch files
	for (const [errorType, rows] of byType) {
		rows.sort(([a], [b]) => a.localeCompare(b));
		const batches = Math.ceil(rows.length / BATCH_SIZE);
		for (let i = 0; i < batches; i++) {
			const batch = rows.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
			const file = path.join(siteDir, `${errorType}-${i}.js`);
			fs.writeFileSync(
				file,
				`globalThis.data={"articles":${JSON.stringify(batch)},` +
				`"batches":${batches},"timestamp":"${timestamp}"}`,
			);
		}
	}

	// ------- Summary index -------
	const summary: SummaryRow[] = [...byType.entries()]
		.map(([type, rows]) => [type, rows.length] as SummaryRow)
		.sort(([a], [b]) => a.localeCompare(b));
	writeDataFile(path.join(siteDir, 'index.js'), summary, timestamp);

	// ------- Top-level index -------
	writeDataFile(path.join(dataDir, 'index.js'), [LANG]);

	console.log(`Report generated: ${errors.size} pages, ${summary.reduce((s, [, n]) => s + n, 0)} unique type-page pairs`);
	console.log(`Output: ${reportDir}`);
}
