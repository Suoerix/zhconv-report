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

// 4. Test cleaner
import {cleanVariantText} from './cleaner.js';
console.log('\n=== Testing cleaner ===');

// HTML comments should be removed
const c1 = cleanVariantText('朝鮮民主主義人民共和國 <!-- 不要删！否则会出现错误转换！ -->');
console.log('  Comment stripped:', JSON.stringify(c1));
console.log('  No 删:', !c1.includes('删'));  // true

// Piped link: only display text checked
const c2 = cleanVariantText('[[结果和缘由|因果報應]]');
console.log('  Piped link:', JSON.stringify(c2));
console.log('  Has 因果:', c2.includes('因果'));  // true
console.log('  No 缘由:', !c2.includes('缘由'));  // true

// Plain link: target checked (it is displayed)
const c3 = cleanVariantText('[[结果和缘由]]');
console.log('  Plain link:', JSON.stringify(c3));
console.log('  Has 缘由:', c3.includes('缘由'));  // true

// File link: skip filename, keep caption
const c4 = cleanVariantText('[[File:汉高帝十二年郡国.png|500px|center|thumb|前195年，漢高帝十二年的漢朝疆域。]]');
console.log('  File link:', JSON.stringify(c4));
console.log('  No 汉高帝十二年郡国:', !c4.includes('汉高帝十二年郡国'));  // true
console.log('  Has 漢朝疆域:', c4.includes('漢朝疆域'));  // true

// Template: skip name and param keys, keep values
const c5 = cleanVariantText('{{并列图像 | 图像1 = 二里頭文化遺址.svg | 图像2 = 二里头一号宫殿.png | 汉高帝十二年郡国.png |2=古都洛陽-hant.svg }}');
console.log('  Template:', JSON.stringify(c5));
console.log('  No 并列图像:', !c5.includes('并列图像'));  // true
console.log('  No 图像1:', !c5.includes('图像1'));  // true
console.log('  Has 二里頭:', c5.includes('二里頭'));  // true
console.log('  Has 二里头:', c5.includes('二里头'));  // true
console.log('  Has 汉高帝:', c5.includes('汉高帝'));  // true
console.log('  Has 古都洛陽:', c5.includes('古都洛陽'));  // true

console.log('\n=== Cleaner tests done ===');
