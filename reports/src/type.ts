import {load, addLink, createTd, insertRow} from './common';

declare const data: {
	articles: [string, number, number, string, string, string, string][];
	batches: number;
	timestamp?: string;
};

const params = new URLSearchParams(location.search);
const lang = params.get('lang') ?? 'zh';
const errorType = params.get('type') ?? '';
const batch = parseInt(params.get('batch') ?? '0');

const h2 = document.querySelector('h2')!;
h2.textContent = `${errorType}`;

load(`./data/${lang}/${errorType}-${batch}.js`, () => {
	if (data.timestamp) {
		h2.textContent += ` (${data.timestamp})`;
	}

	// Navigation for batches
	if (data.batches > 1) {
		const nav = document.getElementById('nav')!;
		for (let i = 0; i < data.batches; i++) {
			if (i > 0) {
				nav.append(' | ');
			}
			if (i === batch) {
				const span = document.createElement('strong');
				span.textContent = String(i + 1);
				nav.append(span);
			} else {
				const a = document.createElement('a');
				a.href = `./type.html?lang=${lang}&type=${errorType}&batch=${i}`;
				a.textContent = String(i + 1);
				nav.append(a);
			}
		}
	}

	for (const [page, line, col, variant, text, chars, excerpt] of data.articles) {
		insertRow(
			addLink('td', page, `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page)}`),
			createTd(String(line)),
			createTd(String(col)),
			createTd(variant),
			createTd(text),
			createTd(chars, 'bad-char'),
			createTd(excerpt, 'excerpt mono'),
		);
	}
});
