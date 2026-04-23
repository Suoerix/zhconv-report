/**
 * parallel.ts — Multi-file parallel dump scanner using cluster
 *
 * When zhwiki dumps are split into multiple files, this module forks
 * worker processes to scan them in parallel.
 */

import cluster, {type Worker as ClusterWorker} from 'cluster';
import fs from 'fs';
import path from 'path';
import os from 'os';
import type {CharsetData} from './charsets.js';
import type {TemplateNames} from './api.js';
import type {ConvError} from './checker.js';
import type {ScanStats} from './scanner.js';
import {scan} from './scanner.js';
import {green, red} from './util.js';

/* ------------------------------------------------------------------ */
/*  Types                                                             */
/* ------------------------------------------------------------------ */

interface WorkerResult {
	errors: [string, ConvError[]][];
	stats: ScanStats;
}

/* ------------------------------------------------------------------ */
/*  File discovery                                                    */
/* ------------------------------------------------------------------ */

/**
 * Find all dump split files in a directory.
 * Pattern: zhwiki-latest-pages-articlesN.xml-pXpY.bz2
 */
export function findDumpFiles(dumpDir: string): string[] {
	const pattern = /^zhwiki-latest-pages-articles\d.*\.bz2$/u;
	return fs.readdirSync(dumpDir)
		.filter(f => pattern.test(f))
		.map(f => path.join(dumpDir, f))
		.sort();
}

/* ------------------------------------------------------------------ */
/*  Parallel scanner                                                  */
/* ------------------------------------------------------------------ */

export async function scanParallel(
	files: string[],
	charsets: CharsetData,
	templateNames: TemplateNames,
	maxWorkers?: number,
): Promise<{errors: Map<string, ConvError[]>; stats: ScanStats}> {
	const numWorkers = Math.min(
		maxWorkers ?? os.availableParallelism(),
		files.length,
	);

	console.log(green(`Starting parallel scan: ${files.length} files, ${numWorkers} workers`));

	return new Promise((resolve, reject) => {
		const allErrors = new Map<string, ConvError[]>();
		const totalStats: ScanStats = {total: 0, scanned: 0, withErrors: 0, errorCount: 0};

		let fileIdx = 0;
		let doneWorkers = 0;

		console.time('parallel-scan');

		// Fork workers
		const workers = Array.from({length: numWorkers}, () => cluster.fork());

		const assignFile = (worker: ClusterWorker): void => {
			if (fileIdx < files.length) {
				const file = files[fileIdx]!;
				fileIdx++;
				worker.send({type: 'scan', file, charsets, templateNames});
			} else {
				worker.send({type: 'exit'});
			}
		};

		for (const worker of workers) {
			worker.on('message', (msg: {type: string} & WorkerResult) => {
				if (msg.type === 'done') {
					// Merge results
					for (const [page, errs] of msg.errors) {
						allErrors.set(page, errs);
					}
					totalStats.total += msg.stats.total;
					totalStats.scanned += msg.stats.scanned;
					totalStats.withErrors += msg.stats.withErrors;
					totalStats.errorCount += msg.stats.errorCount;

					// Assign next file or disconnect
					assignFile(worker);
				}
			});

			worker.on('exit', (code) => {
				doneWorkers++;
				if (code && code !== 0) {
					console.error(red(`Worker ${worker.id} exited with code ${code}`));
				}
				if (doneWorkers === numWorkers) {
					console.timeEnd('parallel-scan');
					console.log(green(
						`Total: scanned ${totalStats.scanned} / ${totalStats.total} pages, ` +
						`${totalStats.withErrors} pages with ${totalStats.errorCount} errors`,
					));
					resolve({errors: allErrors, stats: totalStats});
				}
			});

			// Assign first file
			assignFile(worker);
		}
	});
}

/* ------------------------------------------------------------------ */
/*  Worker entry point                                                */
/* ------------------------------------------------------------------ */

export function runWorker(): void {
	process.on('message', async (msg: {
		type: string;
		file?: string;
		charsets?: CharsetData;
		templateNames?: TemplateNames;
	}) => {
		if (msg.type === 'exit') {
			process.disconnect();
			return;
		}

		if (msg.type === 'scan' && msg.file && msg.charsets && msg.templateNames) {
			// Reconstruct Sets from plain objects (IPC serialises Sets as {})
			const charsets: CharsetData = {
				hantChars: new Set(msg.charsets.hantChars as unknown as string[]),
				hansChars: new Set(msg.charsets.hansChars as unknown as string[]),
			};
			const templateNames: TemplateNames = {
				noteTA: new Set(msg.templateNames.noteTA as unknown as string[]),
				lan: new Set(msg.templateNames.lan as unknown as string[]),
			};

			try {
				const {errors, stats} = await scan(msg.file, charsets, templateNames);
				const serialised: [string, ConvError[]][] = [...errors.entries()];
				process.send!({type: 'done', errors: serialised, stats});
			} catch (e) {
				console.error(red(`Worker error scanning ${msg.file}:`), e);
				process.send!({
					type: 'done',
					errors: [],
					stats: {total: 0, scanned: 0, withErrors: 0, errorCount: 0},
				});
			}
		}
	});
}
