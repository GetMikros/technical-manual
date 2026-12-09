// Runs `astro dev` and restarts it when the shape of the book changes: a page is added, removed or
// renamed, or book/SUMMARY.md changes. The dev server reads the book, a folder outside the site, when it
// starts. It does not rescan it for new pages, and it reads the sidebar from SUMMARY.md only then.
// Edits to the text of a page need no restart.
//
// If `astro dev` exits on its own, for example on a config error, this does not start it again in a
// loop. It waits for the next change to the book, which starts it again.

import { spawn } from 'node:child_process';
import { readFileSync, watch } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bookDir, bookPath, pageFiles } from '../tools/book.mjs';

const siteDir = dirname(fileURLToPath(import.meta.url));
const astro = join(dirname(createRequire(import.meta.url).resolve('astro/package.json')), 'bin', 'astro.mjs');

let child = null;
let restarting = false;
let stopping = false;
let timer = null;

// The pages of the book and the text of SUMMARY.md. A save that rewrites a file through a temporary
// name looks like a rename, but leaves this unchanged.
function shape() {
	try {
		return JSON.stringify([pageFiles().map(bookPath), readFileSync(join(bookDir, 'SUMMARY.md'), 'utf8')]);
	} catch {
		return null; // the book is changing under us; the next event tries again
	}
}
let seen = shape();

function start() {
	child = spawn(process.execPath, [astro, 'dev', ...process.argv.slice(2)], { cwd: siteDir, stdio: 'inherit' });
	child.on('exit', (code) => {
		child = null;
		if (restarting) {
			restarting = false;
			start();
		} else if (!stopping) {
			console.log(`\n[dev] astro dev exited with code ${code}. Waiting for a change to the book to start it again.`);
		}
	});
}

function check() {
	const now = shape();
	if (now === null || now === seen) return;
	seen = now;
	console.log('\n[dev] the book changed shape: restarting the dev server');
	if (child) {
		restarting = true;
		child.kill('SIGTERM'); // its exit handler starts the next one
	} else {
		start();
	}
}

watch(bookDir, { recursive: true }, (event, name) => {
	if (!(name ?? '').endsWith('.md')) return;
	clearTimeout(timer);
	timer = setTimeout(check, 500);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, () => {
		stopping = true;
		child?.kill(signal);
		process.exit(0);
	});
}

start();
