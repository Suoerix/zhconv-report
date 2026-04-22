import {load, createTd, insertRow} from './common';

declare const data: [string, string, number, number, string, string, string][] & {timestamp?: string};

const params = new URLSearchParams(location.search);
const lang = params.get('lang') ?? 'zh';
const page = params.get('page') ?? '';

const h2 = document.querySelector('h2')!;
h2.textContent = page;

// Compute hash the same way as the backend
async function sha256hex(str: string): Promise<string> {
	const buf = new TextEncoder().encode(str);
	const hash = await crypto.subtle.digest('SHA-256', buf);
	return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 8);
}

(async () => {
	const hash = await sha256hex(page);
	load(`./data/${lang}/pages/${hash}.js`, () => {
		if (data.timestamp) {
			h2.textContent += ` (${data.timestamp})`;
		}
		for (const [errorType, variant, line, col, text, chars, excerpt] of data) {
			insertRow(
				createTd(errorType),
				createTd(variant),
				createTd(String(line)),
				createTd(String(col)),
				createTd(text),
				createTd(chars, 'bad-char'),
				createTd(excerpt, 'excerpt mono'),
			);
		}
	});
})();
