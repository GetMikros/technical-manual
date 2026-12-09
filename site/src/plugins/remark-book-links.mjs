// Pages link to each other with relative .md paths, so that the links work on GitHub and in an editor.
// On the site a page is a route, so this rewrites `../kernel/ipc.md#send` to `<base>/kernel/ipc/#send`.
// tools/check.mjs has already checked that every such link points at a page of the book.

import { dirname, relative, resolve, sep } from 'node:path';
import { bookDir, slugOf } from '../../../tools/book.mjs';

export default function remarkBookLinks({ base = '/' } = {}) {
	const prefix = base.replace(/\/$/, '');
	return (tree, file) => {
		const visit = (node) => {
			if (node.type === 'link' && typeof node.url === 'string' && !/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(node.url)) {
				const [path, hash] = node.url.split('#');
				if (path.endsWith('.md')) {
					const slug = slugOf(relative(bookDir, resolve(dirname(file.path), path)).split(sep).join('/'));
					node.url = `${prefix}/${slug === 'index' ? '' : `${slug}/`}${hash ? `#${hash}` : ''}`;
				}
			}
			node.children?.forEach(visit);
		};
		visit(tree);
	};
}
