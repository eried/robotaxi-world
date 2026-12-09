// House style: keeps the UI from drifting back to the generic AI-generated look.
import { describe, it, expect } from 'vitest';

const raw = (m: Record<string, unknown>) => m as Record<string, string>;
const code = raw(import.meta.glob(['/src/**/*.{ts,css}', '/tools/*.html', '/index.html', '/README.md', '/docs/*.md'], { query: '?raw', import: 'default', eager: true }));
const EM = String.fromCharCode(0x2014);

describe('house style', () => {
  it('reads the files it checks', () => {
    expect(Object.keys(code).length).toBeGreaterThan(20);
  });

  it('has no em dashes in code, UI text or docs', () => {
    expect(Object.keys(code).filter((f) => code[f].includes(EM))).toEqual([]);
  });

  it('has square corners and no frosted glass in the UI', () => {
    for (const f of ['/src/style.css', '/tools/models.html']) {
      expect(code[f], f).toBeDefined();
      expect(code[f], f).not.toMatch(/border-radius|backdrop-filter/);
    }
  });

  it('has no sparkle glyphs in UI text', () => {
    expect(Object.keys(code).filter((f) => f.endsWith('.ts') && /[✦✨]/.test(code[f]))).toEqual([]);
  });
});
