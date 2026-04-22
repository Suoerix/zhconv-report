/**
 * api.ts — MediaWiki API client
 *
 * Fetches redirect lists for NoteTA, NoteTA-lite, and Lan templates
 * so that we can recognise them regardless of which redirect name the
 * article uses.
 */

/* ------------------------------------------------------------------ */
/*  Public types                                                      */
/* ------------------------------------------------------------------ */

export interface TemplateNames {
	/** "NoteTA" plus all its redirect names (original casing) */
	noteTA: Set<string>;
	/** "Lan" plus all its redirect names */
	lan: Set<string>;
}

/* ------------------------------------------------------------------ */
/*  API helpers                                                       */
/* ------------------------------------------------------------------ */

const API_URL = 'https://zh.wikipedia.org/w/api.php';
const UA = 'zhconv-report/0.1 (https://github.com/)';

interface RedirectEntry {
	ns: number;
	title: string;
}
interface QueryPage {
	pageid?: number;
	ns: number;
	title: string;
	redirects?: RedirectEntry[];
}

/**
 * Query the MediaWiki API for redirects to the given template titles.
 */
async function queryRedirects(titles: string[]): Promise<Map<string, string[]>> {
	const params = new URLSearchParams({
		action: 'query',
		prop: 'redirects',
		titles: titles.join('|'),
		rdlimit: 'max',
		rdnamespace: '10',  // Template namespace
		format: 'json',
		formatversion: '2',
	});

	const response = await fetch(`${API_URL}?${params}`, {
		headers: {'User-Agent': UA},
	});

	if (!response.ok) {
		throw new Error(`API request failed: ${response.status} ${response.statusText}`);
	}

	const json = await response.json() as {query: {pages: QueryPage[]}};
	const result = new Map<string, string[]>();

	for (const page of json.query.pages) {
		const redirectNames = (page.redirects ?? [])
			.map(r => r.title.replace(/^(?:Template|模板|样板):/iu, ''));
		result.set(page.title, redirectNames);
	}

	return result;
}

/* ------------------------------------------------------------------ */
/*  Public API                                                        */
/* ------------------------------------------------------------------ */

/**
 * Fetch template redirect information from the zhwiki API.
 * Falls back to hardcoded defaults if the API is unreachable.
 */
export async function fetchTemplateRedirects(): Promise<TemplateNames> {
	const noteTA = new Set<string>(['NoteTA', 'NoteTA-lite', 'Noteta', 'NoteTa', 'NOTETA', 'noteTA', 'Noteta-lite']);
	const lan = new Set<string>(['Lan', 'lan', 'LAN']);

	try {
		console.log('Fetching template redirects from zhwiki API...');
		const redirectMap = await queryRedirects([
			'Template:NoteTA',
			'Template:NoteTA-lite',
			'Template:Lan',
		]);

		for (const [title, redirects] of redirectMap) {
			const baseName = title.replace(/^Template:/u, '');
			if (baseName === 'NoteTA' || baseName === 'NoteTA-lite') {
				noteTA.add(baseName);
				for (const r of redirects) {
					noteTA.add(r);
				}
			} else if (baseName === 'Lan') {
				lan.add(baseName);
				for (const r of redirects) {
					lan.add(r);
				}
			}
		}

		console.log(`  NoteTA names: ${[...noteTA].join(', ')}`);
		console.log(`  Lan names: ${[...lan].join(', ')}`);
	} catch (e) {
		console.error('Failed to fetch template redirects, using defaults:', e);
	}

	return {noteTA, lan};
}
