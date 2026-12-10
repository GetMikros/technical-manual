// The site builds the Markdown in ../book. Nothing here is content: titles and order come from
// the book itself (book/SUMMARY.md and each page's frontmatter).

import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import { readSummary, slugOf } from '../tools/book.mjs';
import remarkBookLinks from './src/plugins/remark-book-links.mjs';

// Where the site is hosted, when it is not at the root of its host. DOCS_SITE is the origin, such as
// https://example.org, and DOCS_BASE is the path under it, such as /manual. Without them the site is
// built for the root.
const site = process.env.DOCS_SITE || undefined;
const base = process.env.DOCS_BASE || '/';

const summary = readSummary();

// A chapter with section pages is a collapsible group named after the chapter. Its first link is the
// chapter's own page, labelled Overview, so that the title is not repeated.
function entry(item) {
	const slug = slugOf(item.path);
	if (item.children.length === 0) return { label: item.title, slug };
	return { label: item.title, collapsed: true, items: [{ label: 'Overview', slug, attrs: { 'data-chapter-page': '' } }, ...item.children.map(entry)] };
}

export default defineConfig({
	site,
	base,
	server: { host: '127.0.0.1', port: 4321 },
	markdown: { processor: unified({ remarkPlugins: [[remarkBookLinks, { base }]] }) },
	integrations: [
		// mermaid must come before starlight, or the diagrams are shown as code.
		mermaid({ theme: 'neutral', autoTheme: true }),
		starlight({
			title: summary.title ?? 'Technical manual',
			description: 'How Mikros works: systems, interfaces, behavior and failure modes.',
			lastUpdated: false,
			customCss: ['./src/styles/custom.css'],
			components: { PageTitle: './src/components/PageTitle.astro' },
			sidebar: [
				...summary.front.map(entry),
				...summary.parts.map((part) => ({ label: part.title, items: part.items.map(entry) })),
				...summary.back.map(entry),
			],
		}),
	],
});
