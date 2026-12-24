import { describe, expect, it } from 'vitest';
import {
  applyMetadata,
  parseUserScriptMetadata,
  scriptFieldsFromMetadata,
} from '../../src/services/scripts/MetadataParser.js';
import { scriptMatchesUrl } from '../../src/services/scripts/adapter/scriptNormalizer.js';
import { buildImportedScript } from '../../src/dashboard/dashboard-logic.js';

const wrap = (...lines) =>
  ['// ==UserScript==', ...lines.map((line) => `// @${line}`), '// ==/UserScript=='].join('\n');
const fields = (...lines) => scriptFieldsFromMetadata(parseUserScriptMetadata(wrap(...lines)));

describe('applyMetadata', () => {
  const code = `${wrap(
    'name         Keep',
    'name:fr      Garder',
    'version      2.0.0',
    'match        https://a.test/*',
    'include      /^https:\\/\\/b\\.test/',
    'connect      api.test',
    'updateURL    https://u.test/k.user.js',
    'run-at       document-body',
    'grant        GM_getValues',
    'grant        GM_cookie'
  )}\nconsole.log('$&');`;
  const settings = () => {
    const metadata = parseUserScriptMetadata(code);
    return { ...scriptFieldsFromMetadata(metadata), author: 'Anonymous', injectInto: 'default' };
  };

  it('leaves the header untouched when nothing changed', () => {
    expect(applyMetadata(code, settings())).toBe(code);
  });

  it('changes only the edited settings', () => {
    const updated = applyMetadata(code, {
      ...settings(),
      name: 'New $& name',
      targetUrls: ['https://c.test/*'],
      injectInto: 'main',
      gmGetValue: false,
      gmSetValue: true,
    });
    expect(updated).toContain('// @name         New $& name');
    expect(updated).toContain('// @match        https://c.test/*');
    expect(updated).not.toContain('https://a.test/*');
    expect(updated).toContain('// @inject-into  page');
    expect(updated).toContain('GM_setValue');
    expect(updated).not.toContain('GM_getValues');
    for (const kept of ['name:fr', 'b\\.test', 'api.test', 'updateURL', 'GM_cookie', "log('$&')"]) {
      expect(updated).toContain(kept);
    }
  });

  it('adds a header when there is none', () => {
    expect(applyMetadata('x();', { name: 'A' })).toMatch(/^\/\/ ==UserScript==[\s\S]+x\(\);$/);
  });
});

describe('match rules from other managers', () => {
  it('applies @exclude-match as a match pattern', () => {
    const script = fields('match https://*.foo.com/*', 'exclude-match *://*.foo.com/private/*');
    expect(scriptMatchesUrl(script, 'https://foo.com/ok')).toBe(true);
    expect(scriptMatchesUrl(script, 'https://foo.com/private/x')).toBe(false);
  });

  it('supports host wildcards and .tld without matching across the path', () => {
    const script = fields('include https://www.google.*/search*', 'match *://*.shop.tld/*');
    expect(scriptMatchesUrl(script, 'https://www.google.co.uk/search?q=1')).toBe(true);
    expect(scriptMatchesUrl(script, 'https://evil.test/www.google.com/search')).toBe(false);
    expect(scriptMatchesUrl(script, 'https://shop.co.uk/')).toBe(true);
    expect(scriptMatchesUrl(script, 'https://my.shop.de/')).toBe(true);
    expect(scriptMatchesUrl(script, 'https://notshop.de/')).toBe(false);
  });

  it('treats scheme-less @include globs as whole-URL globs', () => {
    const script = fields('include *example.com/watch*');
    expect(scriptMatchesUrl(script, 'https://www.example.com/watch?v=1')).toBe(true);
    expect(scriptMatchesUrl(script, 'https://www.example.com/')).toBe(false);
  });

  it('survives keys that collide with parser fields', () => {
    expect(fields('requires x', 'require https://a.test/x.js').requires).toEqual([
      'https://a.test/x.js',
    ]);
  });
});

describe('buildImportedScript', () => {
  it('does not widen a script that only has a regex @include', async () => {
    const script = await buildImportedScript(
      wrap('name A', 'include /^https:\\/\\/a\\.test/'),
      'a.user.js',
      true
    );
    expect(script.targetUrls).toEqual([]);
    expect(scriptMatchesUrl(script, 'https://a.test/')).toBe(true);
    expect(scriptMatchesUrl(script, 'https://b.test/')).toBe(false);
  });
});
