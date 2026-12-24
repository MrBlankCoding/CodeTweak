import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleCrossOriginXmlhttpRequest } from '../../src/background/networkService.js';
import { GMAPIHandler } from '../../src/background/gmApiHandler.js';

function setup(stored) {
  global.chrome = { storage: { local: { get: vi.fn(async (key) => ({ [key]: stored[key] })) } } };
}

describe('GM_xmlhttpRequest requests', () => {
  beforeEach(() => {
    setup({});
    global.fetch = vi.fn(async () => new Response('ok'));
  });

  it('sends cookies unless anonymous', async () => {
    await handleCrossOriginXmlhttpRequest({ url: 'https://example.com/' });
    await handleCrossOriginXmlhttpRequest({ url: 'https://example.com/', anonymous: true });
    expect(global.fetch.mock.calls.map(([, options]) => options.credentials)).toEqual([
      'include',
      'omit',
    ]);
  });

  it('sends binary bodies with their content type', async () => {
    await handleCrossOriginXmlhttpRequest({
      url: 'https://example.com/',
      method: 'POST',
      dataBase64: btoa('abc'),
      dataType: 'image/png',
    });
    const [, options] = global.fetch.mock.calls[0];
    expect([...options.body]).toEqual([97, 98, 99]);
    expect(options.headers['Content-Type']).toBe('image/png');
  });

  it('decodes text with the response charset', async () => {
    global.fetch = vi.fn(
      async () =>
        new Response(new Uint8Array([0x93, 0xfa, 0x96, 0x7b]), {
          headers: { 'content-type': 'text/plain; charset=shift_jis' },
        })
    );
    const { result } = await handleCrossOriginXmlhttpRequest({ url: 'https://example.com/' });
    expect(result.responseText).toBe('日本');
  });

  it('hides responses redirected to a disallowed host', async () => {
    global.fetch = vi.fn(async () =>
      Object.defineProperty(new Response('secret'), 'url', { value: 'https://evil.test/' })
    );
    const response = await handleCrossOriginXmlhttpRequest(
      { url: 'https://example.com/' },
      { isAllowedUrl: (url) => !url.includes('evil') }
    );
    expect(response).toEqual({ error: expect.stringMatching(/redirected/) });
  });
});

describe('GM API defaults on a fresh install', () => {
  beforeEach(() => {
    global.fetch = vi.fn(async () => new Response('ok'));
  });

  it('allows cross-origin requests before any settings are saved', async () => {
    setup({});
    const { result } = await handleCrossOriginXmlhttpRequest({ url: 'https://example.com/' });
    expect(result.responseText).toBe('ok');
  });

  it('blocks cross-origin requests once turned off', async () => {
    setup({ settings: { allowExternalResources: false } });
    const { error } = await handleCrossOriginXmlhttpRequest({ url: 'https://example.com/' });
    expect(error).toMatch(/disabled/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('authorizes scripts that match <all_urls>', async () => {
    setup({ scripts: [{ id: 's', enabled: true, targetUrls: ['<all_urls>'], gmSetValue: true }] });
    const handler = new GMAPIHandler('s', { url: 'https://example.com/' }, {});
    expect(await handler.authorize('setValue')).toBeNull();
  });
});
