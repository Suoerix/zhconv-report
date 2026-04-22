/**
 * util.ts — Shared utilities
 *
 * Reuses patterns from lint-wiki-dumps for XML dump streaming,
 * file I/O, and console output.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import bz2 from 'unbzip2-stream';
import XmlStream from 'xml-stream';

/* ------------------------------------------------------------------ */
/*  Console helpers                                                   */
/* ------------------------------------------------------------------ */

/** Overwrite current stdout line (progress indicator). */
export function refreshStdout(msg: string): void {
	if (process.stdout.isTTY) {
		process.stdout.clearLine(0);
		process.stdout.cursorTo(0);
		process.stdout.write(msg);
	}
}

export function green(msg: string): string {
	return `\x1b[32m${msg}\x1b[0m`;
}

export function red(msg: string): string {
	return `\x1b[31m${msg}\x1b[0m`;
}

/* ------------------------------------------------------------------ */
/*  FS helpers                                                        */
/* ------------------------------------------------------------------ */

export function mkdir(dir: string, empty?: boolean): void {
	if (fs.existsSync(dir)) {
		if (!empty) {
			return;
		}
		fs.rmSync(dir, {recursive: true});
	}
	fs.mkdirSync(dir, {recursive: true});
}

export function replaceTilde(str: string): string {
	return str.replace(/^~/u, os.homedir());
}

/* ------------------------------------------------------------------ */
/*  XML Dump streaming                                                */
/* ------------------------------------------------------------------ */

export function getXmlStream(file: string): XmlStream {
	console.log(green(`Unzipping and reading ${file}`));
	const readable = fs.createReadStream(file).pipe(bz2());
	const stream = new XmlStream(readable);
	readable.on('error', (e: Error) => {
		console.error(red(`Error unzipping ${file}`));
		throw e;
	});
	stream._preserveAll = true;
	return stream;
}

export function isArticle($text: string, ns: string, model: string): boolean {
	return ns === '0' && model === 'wikitext' && Boolean($text);
}

/* ------------------------------------------------------------------ */
/*  Report data writer                                                */
/* ------------------------------------------------------------------ */

/**
 * Write a JS data file:  `globalThis.data = <json>`
 */
export function writeDataFile(file: string, data: unknown[], timestamp = ''): void {
	fs.writeFileSync(
		file,
		`globalThis.data=${JSON.stringify(data)}${timestamp && `;data.timestamp="${timestamp}"`}`,
	);
}

export function getTimestamp(date: Date): string {
	return date.toISOString().slice(0, 10);
}

/**
 * Get a SHA-256-based hash path for a page title.
 */
export function getPageHash(lang: string, page: string): string {
	const {createHash} = require('crypto') as typeof import('crypto');
	const hash = createHash('sha256').update(page).digest('hex').slice(0, 8);
	return path.join(lang, 'pages', hash);
}
