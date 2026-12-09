import { h } from './dom';
import { AI_MODEL, AUTHOR_HANDLE, AUTHOR_URL, LIBRARIES } from '../config';
import creditsMd from '../../CREDITS.md?raw';

/** Rows of the asset table in CREDITS.md: | file | title | author | source | licence | */
export function parseCredits(md: string): { file: string; title: string; author: string; source: string; licence: string }[] {
  return md
    .split('\n')
    .filter((l) => l.startsWith('|') && !l.includes('---') && !/^\|\s*File\s*\|/i.test(l))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
    .filter((c) => c.length >= 5)
    .map(([file, title, author, source, licence]) => ({ file, title, author, source: source.replace(/^<|>$/g, ''), licence }));
}

export function renderCredits(): HTMLElement {
  const rows = parseCredits(creditsMd);
  return h('div', { class: 'credits' },
    h('p', { class: 'by' }, 'by ', h('a', { href: AUTHOR_URL, target: '_blank', rel: 'noopener' }, `@${AUTHOR_HANDLE}`)),
    h('p', null, 'Fan-made concept. Not affiliated with Tesla.'),
    h('p', null, `Built with ${AI_MODEL}, ${LIBRARIES.join(', ')}.`),
    h('ul', null, ...rows.map((r) => h('li', null, `${r.title} — ${r.author} · ${r.licence} · `,
      /^https?:/.test(r.source) ? h('a', { href: r.source, target: '_blank', rel: 'noopener' }, 'source') : r.source))),
  );
}
