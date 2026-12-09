// Runs `astro dev` and restarts it when a page of the book is added, removed or renamed, or when
// book/SUMMARY.md changes. The dev server reads the book, a folder outside the site, when it starts
// and does not rescan it for new pages, and it reads the sidebar from SUMMARY.md when it starts.
// Edits to the text of a page need no restart.

import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteDir = dirname(fileURLToPath(import.meta.url));
const bookDir = join(siteDir, '..', 'book');
const astro = join(dirname(createRequire(import.meta.url).resolve('astro/package.json')), 'bin', 'astro.mjs');

let child = null;
let stopping = false;
let timer = null;

function start() {
	child = spawn(process.execPath, [astro, 'dev', ...process.argv.slice(2)], { cwd: siteDir, stdio: 'inherit' });
	child.on('exit', () => {
		child = null;
		if (!stopping) start();
	});
}

function restart() {
	console.log('\n[dev] the book changed shape: restarting the dev server');
	child?.kill('SIGTERM'); // its exit handler starts the next one
}

watch(bookDir, { recursive: true }, (event, name) => {
	const shapeChanged = event === 'rename' || name === 'SUMMARY.md';
	if (!shapeChanged || !(name ?? '').endsWith('.md')) return;
	clearTimeout(timer);
	timer = setTimeout(restart, 500);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, () => {
		stopping = true;
		child?.kill(signal);
		process.exit(0);
	});
}

start();
