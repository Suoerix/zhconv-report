/**
 * main.ts — Program entry point
 *
 * Usage:
 *   Single file:   node dist/main.js <dumpFile.bz2> [reportOutDir]
 *   Multi-file:    node dist/main.js --parallel <dumpDir> [reportOutDir]
 *
 * Examples:
 *   node dist/main.js ~/dumps/zhwiki-latest-pages-articles.xml.bz2
 *   node dist/main.js --parallel /public/dumps/public/zhwiki/latest
 */

import cluster from 'cluster';
import path from 'path';
import {loadCharsets} from './charsets.js';
import {fetchTemplateRedirects} from './api.js';
import {scan} from './scanner.js';
import {generateReport} from './report.js';
import {findDumpFiles, scanParallel, runWorker} from './parallel.js';
import {replaceTilde, green} from './util.js';

/* ------------------------------------------------------------------ */
/*  Worker mode                                                       */
/* ------------------------------------------------------------------ */

if (cluster.isWorker) {
	runWorker();
} else {

/* ------------------------------------------------------------------ */
/*  Primary mode                                                      */
/* ------------------------------------------------------------------ */

(async () => {
	const args = process.argv.slice(2);
	const isParallel = args[0] === '--parallel';
	if (isParallel) {
		args.shift();
	}

	if (args.length < 1) {
		console.error('Usage: node dist/main.js [--parallel] <dumpFileOrDir> [reportOutDir]');
		process.exit(1);
	}

	const target = replaceTilde(args[0]!);
	const reportOutDir = args[1] ? replaceTilde(args[1]) : undefined;

	// 1. Load character sets
	const dictDir = path.join(__dirname, '..', 'data', 'opencc');
	console.log(green('Loading OpenCC character sets...'));
	const charsets = loadCharsets(dictDir);

	// 2. Fetch template redirects
	const templateNames = await fetchTemplateRedirects();

	// 3. Scan
	let errors: Map<string, import('./checker.js').ConvError[]>;

	if (isParallel) {
		// Multi-file parallel mode
		const files = findDumpFiles(target);
		if (files.length === 0) {
			console.error(`No dump files found in ${target}`);
			process.exit(1);
		}
		console.log(green(`Found ${files.length} dump files in ${target}`));

		// Convert Sets to arrays for IPC serialisation
		const charsetsForIPC = {
			hantChars: [...charsets.hantChars] as unknown as Set<string>,
			hansChars: [...charsets.hansChars] as unknown as Set<string>,
		};
		const templateNamesForIPC = {
			noteTA: [...templateNames.noteTA] as unknown as Set<string>,
			lan: [...templateNames.lan] as unknown as Set<string>,
		};

		const result = await scanParallel(files, charsetsForIPC, templateNamesForIPC);
		errors = result.errors;
	} else {
		// Single-file mode
		console.log(green(`Scanning dump: ${target}`));
		const result = await scan(target, charsets, templateNames);
		errors = result.errors;
	}

	// 4. Generate report
	console.log(green('Generating report...'));
	generateReport(errors, reportOutDir);

	console.log(green('Done.'));
	process.exit(0);
})().catch(e => {
	console.error(e);
	process.exit(1);
});

} // end primary
