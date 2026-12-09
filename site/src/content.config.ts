import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';

// The docs collection is the book, one folder up. tools/check.mjs checks the same files. The glob skips
// files whose names start with `_`, and the checker rejects such names.
// src/content/i18n/en.json renames Starlight's first "On this page" entry, because every page
// starts with its own `## Overview`.
export const collections = {
	docs: defineCollection({
		loader: glob({ base: '../book', pattern: ['**/[^_]*.md', '!SUMMARY.md'] }),
		schema: docsSchema(),
	}),
	i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
