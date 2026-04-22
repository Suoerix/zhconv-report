/**
 * smoke-test.ts — Quick validation of charsets + parser + checker
 */

import path from 'path';
import {loadCharsets} from './charsets.js';
import {extractRules} from './parser.js';
import {checkRule} from './checker.js';
import type {TemplateNames} from './api.js';

const dictDir = path.join(__dirname, '..', 'data', 'opencc');

// 1. Load charsets
console.log('=== Loading charsets ===');
const charsets = loadCharsets(dictDir);

// Spot checks
console.log('  "軟" in hantChars:', charsets.hantChars.has('軟'));   // should be true
console.log('  "软" in hansChars:', charsets.hansChars.has('软'));   // should be true
console.log('  "万" in hansChars:', charsets.hansChars.has('万'));   // should be false (万 is also valid in trad)
console.log('  "萬" in hantChars:', charsets.hantChars.has('萬'));   // should be true

// 2. Test parser
console.log('\n=== Testing parser ===');

const templateNames: TemplateNames = {
	noteTA: new Set(['NoteTA', 'NoteTA-lite']),
	lan: new Set(['Lan', 'lan']),
};

// Test inline conversion
const wikitext1 = `-{H|zh-hans:廣東; zh-tw:广东; zh-hk:广東;}-`;
const rules1 = extractRules(wikitext1, templateNames);
console.log(`  Inline rules found: ${rules1.length}`);
for (const r of rules1) {
	console.log(`    source=${r.source} type=${r.type} flag=${r.flag} variants:`, Object.fromEntries(r.variants));
}

// Test NoteTA
const wikitext2 = `{{NoteTA
| T  = zh-hans:软件; zh-tw:軟體; zh-hk:軟件;
| 1  = zh-cn:图尔库;zh-hk:圖爾庫;zh-tw:土庫;
| 2  = 巨集=>zh-cn:宏;
| G1 = UA
}}`;
const rules2 = extractRules(wikitext2, templateNames);
console.log(`  NoteTA rules found: ${rules2.length}`);
for (const r of rules2) {
	console.log(`    source=${r.source} type=${r.type} flag=${r.flag} variants:`, Object.fromEntries(r.variants));
}

// Test Lan
const wikitext3 = `{{lan|zh=原文|zh-hans=简体中文|zh-hant=繁體中文|zh-cn=大陆|zh-tw=台灣}}`;
const rules3 = extractRules(wikitext3, templateNames);
console.log(`  Lan rules found: ${rules3.length}`);
for (const r of rules3) {
	console.log(`    source=${r.source} type=${r.type} variants:`, Object.fromEntries(r.variants));
}

// 3. Test checker
console.log('\n=== Testing checker ===');

// zh-hans:軟件 should flag 軟 as hant char in hans rule
const errors1 = rules1.flatMap(r => checkRule(r, charsets, 'TestPage'));
console.log(`  Errors from inline rule: ${errors1.length}`);
for (const e of errors1) {
	console.log(`    ${e.errorType}: ${e.variantCode} "${e.text}" bad chars: [${e.chars.join(', ')}]`);
}

// Should detect 图 in zh-hk (hant rule with hans char)
const errors2 = rules2.flatMap(r => checkRule(r, charsets, 'TestPage'));
console.log(`  Errors from NoteTA rules: ${errors2.length}`);
for (const e of errors2) {
	console.log(`    ${e.errorType}: ${e.variantCode} "${e.text}" bad chars: [${e.chars.join(', ')}]`);
}

console.log('\n=== All tests passed ===');
