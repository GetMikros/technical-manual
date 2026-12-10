#!/usr/bin/env node
// Checks the structure of the book against the rules in book/manuals.md.
//
//   node tools/check.mjs                 check every page, print problems, exit 1 if there are any
//   node tools/check.mjs --strict        also fail when diagram syntax cannot be checked (CI uses this)
//   node tools/check.mjs --no-diagrams   skip the diagram syntax check
//   node tools/check.mjs --json          machine-readable output
//
// Plain Node with no dependencies of its own. The diagram check uses the site's copy of mermaid and
// jsdom, so run `npm run setup` first; --strict fails without it. Wording, completeness, `Trigger:` in
// Future and the failing branches of a diagram are for the reviewer.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bookDir, bookPath, normalize, pageFiles, parseFrontmatter, readSummary, repoDir, slugOf, summaryItems } from './book.mjs';

// The sections a page can have, in order. A page named reference.md is a reference page; every other
// page is a concept page. A page has a section only when it applies, and a page may add sections of
// other names anywhere.
const CONCEPT_SECTIONS = ['Overview', 'Model', 'Operations', 'Behavior', 'Implementation', 'Invariants', 'Failure modes', 'Performance', 'Security considerations', 'Considerations', 'Future'];
const REFERENCE_SECTIONS = ['Overview', 'Operations', 'Types', 'Errors'];
const KEYS = ['title', 'description'];
const MAX_LINES = 800;
const MAX_DESCRIPTION = 200;
const MAX_OVERVIEW = 12; // non-blank lines
const FAILURE_COLUMNS = ['Failure', 'Cause', 'Effect', 'Recovery'];

const BANNED = [
	[/\bTBD\b/i, 'a placeholder'],
	[/\b(TODO|FIXME|XXX)\b/, 'a placeholder'],
	[/\b(MUST|SHOULD|MAY)\b/, 'a requirement keyword; write what happens instead'],
	[/<[A-Za-z!][^>\n]*\s[^>\n]*>/, 'text in angle brackets outside code font; fill in the placeholder, or put the text in code font'],
];

// The anchor GitHub's slugger, which Starlight uses, makes from a heading: lowercase, only letters,
// numbers, marks, `_`, `-` and spaces kept, each space a hyphen.
function slugify(text) {
	return text
		.replace(/`/g, '')
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\*{1,2}/g, '')
		.toLowerCase()
		.trim()
		.replace(/[^\p{L}\p{N}\p{M}\p{Pc}\- ]/gu, '')
		.replace(/ /g, '-');
}

const noCode = (text) => text.replace(/`[^`]*`/g, '');
const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/** Splits a page body into headings, fenced blocks and prose lines. Line numbers are 1-based file lines. */
function scan(body, firstLine) {
	const headings = [];
	const fences = [];
	const prose = [];
	let open = null;
	body.split('\n').forEach((text, i) => {
		const line = firstLine + i;
		const fence = /^(\s*)(`{3,}|~{3,})\s*([A-Za-z0-9_-]*)/.exec(text);
		if (open) {
			if (fence && fence[2][0] === open.marker[0] && fence[2].length >= open.marker.length && text.trim() === fence[2]) {
				open.end = line;
				fences.push(open);
				open = null;
			} else open.code.push(text);
			return;
		}
		if (fence) {
			open = { marker: fence[2], lang: fence[3], start: line, end: line, code: [] };
			return;
		}
		const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(text);
		if (h) headings.push({ level: h[1].length, text: h[2], line });
		prose.push({ line, text });
	});
	if (open) fences.push({ ...open, unclosed: true });
	return { headings, fences, prose };
}

function loadPages(problems) {
	const pages = new Map();
	for (const file of pageFiles()) {
		const path = bookPath(file);
		if (path === 'SUMMARY.md') continue;
		const text = normalize(readFileSync(file, 'utf8'));
		const fm = parseFrontmatter(text);
		const { headings, fences, prose } = scan(fm.body, fm.bodyLine);
		const anchors = new Set();
		const seen = new Map();
		for (const h of headings) {
			const slug = slugify(h.text);
			const n = seen.get(slug) ?? 0;
			seen.set(slug, n + 1);
			anchors.add(n === 0 ? slug : `${slug}-${n}`);
		}
		pages.set(path, { path, file, lines: text.replace(/\n$/, '').split('\n').length, fm, headings, fences, prose, anchors });
	}
	// `kernel/ipc.md` and `kernel/ipc/index.md` are the same page address.
	const bySlug = new Map();
	for (const path of pages.keys()) {
		const slug = slugOf(path);
		if (bySlug.has(slug)) problems.push({ file: `book/${path}`, line: 1, message: `\`${path}\` and \`${bySlug.get(slug)}\` are the same page address \`${slug}\`; keep one` });
		else bySlug.set(slug, path);
	}
	return pages;
}

function checkPage(page, pages, out) {
	const err = (line, message) => out.push({ file: `book/${page.path}`, line, message });
	const { data } = page.fm;

	for (const part of page.path.split('/')) {
		if (!/^[a-z0-9]+(-[a-z0-9]+)*(\.md)?$/.test(part)) err(1, `\`${part}\` is not lowercase kebab-case`);
	}
	if (page.lines > MAX_LINES) err(1, `the page has ${page.lines} lines; the limit is ${MAX_LINES}. Split it into section pages`);

	// Frontmatter.
	page.fm.errors.forEach((e) => err(e.line, e.message));
	for (const key of Object.keys(data)) if (!KEYS.includes(key)) err(1, `unknown frontmatter key \`${key}\`; a page has \`title\` and \`description\``);
	for (const key of KEYS) if (data[key] === undefined) err(1, `missing frontmatter key \`${key}\``);
	if (typeof data.description === 'string' && data.description.length > MAX_DESCRIPTION) err(1, `\`description\` is longer than ${MAX_DESCRIPTION} characters`);
	for (const key of KEYS) for (const [re, what] of BANNED) if (typeof data[key] === 'string' && re.test(data[key])) err(1, `\`${key}\` contains ${what}`);

	// Headings.
	let previous = 1;
	for (const h of page.headings) {
		if (h.level === 1) err(h.line, 'a level-1 heading; the page title comes from the frontmatter, so headings start at `##`');
		else if (h.level > previous + 1) err(h.line, `heading level jumps from ${previous} to ${h.level}`);
		if (h.level > 4) err(h.line, 'headings go no deeper than level 4');
		if (/\?$/.test(h.text)) err(h.line, 'a heading that asks a question');
		if (/^open questions?$/i.test(h.text)) err(h.line, 'an `Open questions` heading; settle the questions before they are written');
		previous = h.level;
	}

	// Sections.
	const h2 = page.headings.filter((h) => h.level === 2);
	const sections = h2.map((h, i) => {
		const end = h2[i + 1]?.line ?? Infinity;
		const lines = page.prose.filter((p) => p.line > h.line && p.line < end);
		const fences = page.fences.filter((f) => f.start > h.line && f.start < end);
		const text = lines.filter((p) => p.text.trim() !== '' && !/^#{1,6}\s/.test(p.text));
		return { name: h.text, line: h.line, lines, fences, text };
	});
	const seen = new Set();
	let last = -1;
	const isReference = page.path.split('/').pop() === 'reference.md';
	const known = isReference ? REFERENCE_SECTIONS : CONCEPT_SECTIONS;
	for (const s of sections) {
		if (seen.has(s.name)) err(s.line, `two \`## ${s.name}\` sections`);
		seen.add(s.name);
		if (s.text.length === 0 && s.fences.length === 0) err(s.line, `\`## ${s.name}\` is empty; write what is true, or leave the section out`);
		const rank = known.indexOf(s.name);
		if (rank === -1) continue;
		if (rank < last) err(s.line, `\`## ${s.name}\` is out of order; the sections of ${isReference ? 'a reference' : 'a concept'} page are ${known.join(', ')}`);
		last = Math.max(last, rank);
	}
	if (h2[0]?.text !== 'Overview') err(h2[0]?.line ?? 1, 'a page starts with `## Overview`');
	const overview = sections.find((s) => s.name === 'Overview');
	if (overview && overview.text.length > MAX_OVERVIEW) err(overview.line, `\`## Overview\` has ${overview.text.length} lines; the limit is ${MAX_OVERVIEW}. Say what it is, what it owns and what it depends on, and move the rest into other sections`);
	const failures = sections.find((s) => s.name === 'Failure modes');
	if (failures && failures.text.length > 0) {
		const row = failures.lines.find((p) => p.text.trim().startsWith('|'));
		if (!row) err(failures.line, `\`## Failure modes\` has no table with the columns ${FAILURE_COLUMNS.join(' | ')}`);
		else if (cells(row.text).join(' | ') !== FAILURE_COLUMNS.join(' | ')) err(row.line, `the \`## Failure modes\` table has the columns ${cells(row.text).join(' | ')}; it has ${FAILURE_COLUMNS.join(' | ')}`);
	}

	// Prose. Code is exempt.
	for (const p of page.prose) {
		if (/^#{1,6}\s/.test(p.text) && !/^#{2,6}\s/.test(p.text)) continue;
		const text = noCode(p.text);
		for (const [re, what] of BANNED) if (re.test(text)) err(p.line, `${what}: \`${re.exec(text)[0].slice(0, 40)}\``);
		if (/!\[[^\]]*\]\(/.test(text)) err(p.line, 'images are not supported');
	}
	for (const f of page.fences) {
		if (f.unclosed) err(f.start, 'a code fence that is never closed');
		if (/^(ascii|diagram|graphviz|dot|plantuml)$/.test(f.lang)) err(f.start, `a \`${f.lang}\` diagram; diagrams are \`mermaid\``);
	}

	// Links: relative `.md` paths, with an anchor that exists.
	for (const p of page.prose) {
		for (const m of noCode(p.text).matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
			const target = m[1];
			if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // external
			const [pathPart, anchor] = target.split('#');
			let to = page;
			if (pathPart !== '') {
				if (pathPart.startsWith('/')) { err(p.line, `\`${target}\` is an absolute path; link to a page relatively, as \`../part/page.md\``); continue; }
				if (!pathPart.endsWith('.md')) { err(p.line, `\`${target}\` does not link to a \`.md\` page`); continue; }
				to = pages.get(bookPath(resolve(dirname(page.file), pathPart)));
				if (!to) { err(p.line, `\`${target}\` is not a page of the book`); continue; }
			}
			if (anchor && !to.anchors.has(anchor)) err(p.line, `\`${target}\` points at a heading that does not exist`);
		}
	}
}

function checkSummary(pages, out) {
	const summary = readSummary();
	const err = (line, message) => out.push({ file: 'book/SUMMARY.md', line, message });
	summary.errors.forEach((e) => err(e.line, e.message));
	const listed = new Set();
	for (const item of summaryItems(summary)) {
		if (!pages.has(item.path)) err(item.line, `\`${item.path}\` is listed but is not a page of the book`);
		if (listed.has(item.path)) err(item.line, `\`${item.path}\` is listed twice`);
		listed.add(item.path);
		for (const child of item.children) {
			if (!item.path.endsWith('/index.md')) {
				err(item.line, `\`${item.path}\` has section pages, so it must be the \`index.md\` of its own folder`);
				continue;
			}
			// A section page is in the folder of its parent, or is the `index.md` of a direct sub-folder of it.
			// Folders are compared whole, so `user/services-x/` is not a sub-folder of `user/services/`. A
			// child that is not a page of the book, such as `a/../index.md`, is reported by its own entry.
			if (!pages.has(child.path)) continue;
			const folder = dirname(item.path);
			const inFolder = dirname(child.path) === folder;
			const subFolderIndex = child.path.endsWith('/index.md') && dirname(dirname(child.path)) === folder;
			if (!inFolder && !subFolderIndex) {
				err(child.line, `\`${child.path}\` is a section page of \`${item.path}\`, so it is in \`${folder}/\` or it is the \`index.md\` of a folder directly under \`${folder}/\``);
			}
		}
	}
	for (const path of pages.keys()) if (!listed.has(path)) out.push({ file: `book/${path}`, line: 1, message: `the page is not listed in SUMMARY.md` });
	if (summary.front[0]?.path !== 'index.md') err(1, 'the first front page is `index.md`');
	const titles = new Map();
	for (const page of pages.values()) {
		const t = page.fm.data.title;
		if (typeof t !== 'string') continue;
		if (titles.has(t)) out.push({ file: `book/${page.path}`, line: 1, message: `the title \`${t}\` is also the title of \`${titles.get(t)}\`; titles are unique` });
		else titles.set(t, page.path);
	}
}

async function checkDiagrams(pages, out, strict) {
	const modules = join(repoDir, 'site', 'node_modules');
	const jsdomPath = join(modules, 'jsdom', 'lib', 'api.js');
	const mermaidPath = join(modules, 'mermaid', 'dist', 'mermaid.core.mjs');
	const diagrams = [...pages.values()].flatMap((p) => p.fences.filter((f) => f.lang === 'mermaid').map((f) => ({ page: p, fence: f })));
	if (diagrams.length === 0) return;
	if (!existsSync(jsdomPath) || !existsSync(mermaidPath)) {
		const message = 'diagram syntax was not checked: run `npm run setup` first';
		if (strict) out.push({ file: 'site/', line: 1, message });
		else console.error(`warning: ${message}`);
		return;
	}
	const { JSDOM } = await import(pathToFileURL(jsdomPath).href);
	const dom = new JSDOM('<!doctype html><html><body></body></html>');
	globalThis.window = dom.window;
	globalThis.document = dom.window.document;
	const mermaid = (await import(pathToFileURL(mermaidPath).href)).default;
	for (const { page, fence } of diagrams) {
		try {
			await mermaid.parse(fence.code.join('\n'));
		} catch (e) {
			out.push({ file: `book/${page.path}`, line: fence.start, message: `mermaid cannot parse this diagram: ${String(e.message ?? e).split('\n').slice(0, 2).join(' ')}` });
		}
	}
}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
	const head = readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1);
	console.log(head.slice(0, head.findIndex((l) => !l.startsWith('//'))).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
	process.exit(0);
}
if (!existsSync(join(bookDir, 'SUMMARY.md'))) {
	console.error('book/SUMMARY.md does not exist');
	process.exit(1);
}
const problems = [];
const pages = loadPages(problems);
for (const page of pages.values()) checkPage(page, pages, problems);
checkSummary(pages, problems);
if (!args.includes('--no-diagrams')) await checkDiagrams(pages, problems, args.includes('--strict'));
problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
if (args.includes('--json')) console.log(JSON.stringify({ ok: problems.length === 0, pages: pages.size, problems }, null, 2));
else {
	for (const p of problems) console.log(`${p.file}:${p.line}: ${p.message}`);
	console.log(problems.length === 0 ? `ok: ${pages.size} pages` : `${problems.length} problem${problems.length === 1 ? '' : 's'} in ${pages.size} pages`);
}
process.exit(problems.length === 0 ? 0 : 1);
