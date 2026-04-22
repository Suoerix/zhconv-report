/**
 * main.ts — Program entry point
 *
 * Usage:
 *   node dist/main.js <dumpFile> [reportOutDir]
 *
 * Example:
 *   node dist/main.js ~/dumps/zhwiki-latest-pages-articles.xml.bz2
 */

import path from 'path';
import {loadCharsets} from './charsets.js';
import {fetchTemplateRedirects} from './api.js';
import {scan} from './scanner.js';
import {generateReport} from './report.js';
import {replaceTilde, green} from './util.js';

async function main(): Promise<void> {
	const args = process.argv.slice(2);

	if (args.length < 1) {
		console.error('Usage: node dist/main.js <dumpFile> [reportOutDir]');
		console.error('Example: node dist/main.js ~/dumps/zhwiki-latest-pages-articles.xml.bz2');
		process.exit(1);
	}

	const dumpFile = replaceTilde(args[0]!);
	const reportOutDir = args[1] ? replaceTilde(args[1]) : undefined;

	// 1. Load character sets from OpenCC dictionaries
	const dictDir = path.join(__dirname, '..', 'data', 'opencc');
	console.log(green('Loading OpenCC character sets...'));
	const charsets = loadCharsets(dictDir);

	// 2. Fetch template redirects from API
	const templateNames = await fetchTemplateRedirects();

	// 3. Scan dump
	console.log(green(`Scanning dump: ${dumpFile}`));
	const {errors} = await scan(dumpFile, charsets, templateNames);

	// 4. Generate report
	console.log(green('Generating report...'));
	generateReport(errors, reportOutDir);

	console.log(green('Done.'));
}

main().catch(e => {
	console.error(e);
	process.exit(1);
});
