import { afterEach, describe, expect, it, vi } from 'vitest';

async function setupOffscreen(execCommand) {
  vi.resetModules();
  let handler;
  global.chrome = { runtime: { onMessage: { addListener: (fn) => (handler = fn) } } };
  document.execCommand = execCommand;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await import('../../src/offscreen/offscreen.js');
  return handler;
}

const request = { target: 'offscreen', type: 'copy-to-clipboard', data: '<b>x</b>' };

describe('offscreen', () => {
  afterEach(() => {
    delete document.execCommand;
    vi.restoreAllMocks();
  });

  it('ignores unrelated messages', async () => {
    const handler = await setupOffscreen(vi.fn());
    const sendResponse = vi.fn();
    handler({ target: 'x', type: 'y' }, {}, sendResponse);
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('copies through a copy event with the requested type', async () => {
    const setData = vi.fn();
    const handler = await setupOffscreen(() => {
      const event = new Event('copy', { cancelable: true });
      event.clipboardData = { setData };
      document.dispatchEvent(event);
      return event.defaultPrevented;
    });
    const sendResponse = vi.fn();
    handler({ ...request, mimeType: 'text/html' }, {}, sendResponse);
    expect(setData).toHaveBeenCalledWith('text/html', '<b>x</b>');
    expect(sendResponse).toHaveBeenCalledWith({ success: true });
  });

  it('reports a rejected copy', async () => {
    const handler = await setupOffscreen(() => false);
    const sendResponse = vi.fn();
    handler(request, {}, sendResponse);
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: 'Copy command was rejected.',
    });
  });
});
