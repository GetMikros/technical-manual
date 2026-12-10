// Shared by tools/check.mjs and site/astro.config.mjs. No dependencies, only Node.
//
// It knows three things about the book: where its pages are, how a page's frontmatter is
// read, and how book/SUMMARY.md is read. The rules are written in book/manuals.md.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const bookDir = join(repoDir, 'book');

/** Page text with a BOM removed and every line ending turned into `\n`. */
export function normalize(text) {
	return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

/** Every Markdown file under `dir`, as absolute paths in a stable order. */
export function pageFiles(dir = bookDir) {
	const out = [];
	for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...pageFiles(path));
		else if (entry.name.endsWith('.md')) out.push(path);
	}
	return out;
}

/** The path of a page relative to book/, with forward slashes: `kernel/ipc.md`. */
export function bookPath(file) {
	return relative(bookDir, file).split(sep).join('/');
}

/** The URL slug of a page: `kernel/ipc.md` is `kernel/ipc`, `kernel/ipc/index.md` is `kernel/ipc`, `index.md` is `index`. */
export function slugOf(path) {
	const slug = path.replace(/\.md$/, '').replace(/(^|\/)index$/, '');
	return slug === '' ? 'index' : slug;
}

// A value that YAML would read as something other than text, so that the build and the check agree.
function checkValue(key, v, line, errors) {
	const quote = (why) => errors.push({ line, message: `the value of \`${key}\` ${why}; wrap it in double quotes` });
	if (v === '') return errors.push({ line, message: `frontmatter key \`${key}\` has no value` });
	if (v[0] === '"' || v[0] === "'") {
		if (v.length < 2 || v[v.length - 1] !== v[0]) errors.push({ line, message: `the quoted value of \`${key}\` is not closed on its line` });
		return;
	}
	if (/^[`{}[\]&*!|>%@#]/.test(v) || /^[-?:](\s|$)/.test(v)) quote(`starts with a character that YAML reads as syntax`);
	else if (/:(\s|$)/.test(v) || /\s#/.test(v)) quote('contains `: ` or ` #`, which YAML reads as syntax');
	else if (/^(true|false|yes|no|on|off|null|~)$/i.test(v) || /^[-+]?(\d[\d_]*(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(v)) quote('is read by YAML as a number or a boolean, not text');
}

/**
 * Reads the frontmatter of a page: flat `key: value` lines between two `---` lines, every value text.
 * Returns `{ data, body, bodyLine, errors }`. `bodyLine` is the 1-based line where the body starts, and
 * each error is `{ line, message }`.
 */
export function parseFrontmatter(raw) {
	const text = normalize(raw);
	const lines = text.split('\n');
	const errors = [];
	if (lines[0] !== '---') return { data: {}, body: text, bodyLine: 1, errors: [{ line: 1, message: 'the page does not start with `---` frontmatter' }] };
	const end = lines.indexOf('---', 1);
	if (end === -1) return { data: {}, body: text, bodyLine: 1, errors: [{ line: 1, message: 'the frontmatter is not closed by a `---` line' }] };
	const data = {};
	for (let i = 1; i < end; i++) {
		const line = lines[i];
		if (line.trim() === '') continue;
		const m = /^([A-Za-z][A-Za-z0-9_]*):(?:\s+(.*))?$/.exec(line);
		if (!m) {
			errors.push({ line: i + 1, message: 'a frontmatter line that is not a flat `key: value` line' });
			continue;
		}
		const key = m[1];
		const value = (m[2] ?? '').trim();
		if (key in data) errors.push({ line: i + 1, message: `frontmatter key \`${key}\` appears twice` });
		checkValue(key, value, i + 1, errors);
		data[key] = /^(".*"|'.*')$/.test(value) ? value.slice(1, -1) : value;
	}
	return { data, body: lines.slice(end + 1).join('\n'), bodyLine: end + 2, errors };
}

/**
 * Reads book/SUMMARY.md, the table of contents:
 *
 *     # Mikros technical manual          the one level-1 heading: the book's title
 *     [Introduction](index.md)           front pages, before the first part
 *     ## Part title                      a part
 *     - [Chapter](part/chapter/index.md)       a chapter of the part, with section pages
 *       - [Section](part/chapter/s.md)         a section page, two spaces deeper, in the chapter's folder
 *       - [Group](part/chapter/group/index.md) a section page that has section pages of its own, the
 *         - [Page](part/chapter/group/p.md)      index.md of a folder directly under the chapter's
 *     ---                                after this line: back pages, as front pages
 *     - [Roadmap](roadmap/index.md)      a back page with section pages is a list item
 *       - [Milestone 6](roadmap/m6.md)
 *     [Manuals](manuals.md)
 *
 * Returns `{ title, front, parts, back, errors }`. An item is `{ title, path, line, children }`, a part
 * is `{ title, items }`, and each error is `{ line, message }`.
 */
export function parseSummary(raw) {
	const errors = [];
	const result = { title: null, front: [], parts: [], back: [], errors };
	let part = null;
	let inBack = false;
	const stack = []; // the open items of the current part, one per depth
	normalize(raw).split('\n').forEach((text, index) => {
		const line = index + 1;
		const fail = (message) => errors.push({ line, message });
		if (text.trim() === '') return;
		let m;
		if ((m = /^# (.+)$/.exec(text))) {
			if (result.title) fail('a second level-1 heading');
			result.title = m[1].trim();
		} else if (/^---\s*$/.test(text)) {
			if (inBack) fail('a second `---` line');
			inBack = true;
			part = null;
			stack.length = 0;
		} else if ((m = /^## (.+)$/.exec(text))) {
			if (inBack) return fail('a part after the `---` line');
			part = { title: m[1].trim(), items: [] };
			result.parts.push(part);
			stack.length = 0;
		} else if ((m = /^( *)- \[([^\]]+)\]\(([^)]+)\)\s*$/.exec(text))) {
			const depth = m[1].length / 2;
			if (!Number.isInteger(depth)) return fail('indent by two spaces per level');
			if (depth > stack.length) return fail('nested more than one level below its parent');
			// A list item is a chapter of a part; outside a part it is a front or back page that has section pages.
			const top = part ? part.items : inBack ? result.back : result.front;
			const item = { title: m[2], path: m[3], line, children: [] };
			stack.length = depth;
			(depth === 0 ? top : stack[depth - 1].children).push(item);
			stack.push(item);
		} else if ((m = /^\[([^\]]+)\]\(([^)]+)\)\s*$/.exec(text))) {
			if (part) return fail('a front or back page inside a part; put it before the first part or after the `---` line');
			stack.length = 0; // a plain link ends the section pages of the list item before it
			(inBack ? result.back : result.front).push({ title: m[1], path: m[2], line, children: [] });
		} else {
			fail('not a heading, a page link, a chapter link or a `---` line');
		}
	});
	if (!result.title) errors.push({ line: 1, message: 'there is no level-1 heading with the book title' });
	return result;
}

/** Every item of a parsed summary in reading order, depth first. */
export function summaryItems(summary) {
	const out = [];
	const visit = (item) => {
		out.push(item);
		item.children.forEach(visit);
	};
	summary.front.forEach(visit);
	summary.parts.forEach((p) => p.items.forEach(visit));
	summary.back.forEach(visit);
	return out;
}

export function readSummary() {
	return parseSummary(readFileSync(join(bookDir, 'SUMMARY.md'), 'utf8'));
}
