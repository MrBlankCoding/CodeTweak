import logger from '../shared/utils/logger.js';
import { isFirefox } from '../shared/utils/browser.js';

const MAX_CLIPBOARD_CHARS = 5_000_000;

function toMimeType(type) {
  const value = String(type || 'text').toLowerCase();
  if (value === 'html') return 'text/html';
  return /^text\/[\w.+-]+$/.test(value) ? value : 'text/plain';
}

export class ClipboardService {
  async setClipboard(text, sender, setupOffscreenDocument, type) {
    const mimeType = toMimeType(type);
    const textToCopy = typeof text === 'string' ? text : String(text ?? '');
    if (textToCopy.length > MAX_CLIPBOARD_CHARS) {
      return { error: 'Clipboard data exceeds 5MB limit.' };
    }

    if (chrome.offscreen?.['createDocument'] && chrome.offscreen?.['hasDocument']) {
      try {
        await setupOffscreenDocument();
        const response = await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'copy-to-clipboard',
          data: textToCopy,
          mimeType,
        });
        if (response?.success !== true) throw new Error(response?.error || 'No response');
        return { result: null };
      } catch (e) {
        logger.warn('Offscreen clipboard failed:', e);
      }
    }

    if (isFirefox() && navigator.clipboard?.writeText) {
      try {
        if (mimeType === 'text/html' && typeof ClipboardItem === 'function') {
          const blob = new Blob([textToCopy], { type: mimeType });
          await navigator.clipboard.write([new ClipboardItem({ [mimeType]: blob })]);
          return { result: null };
        }
        await navigator.clipboard.writeText(textToCopy);
        return { result: null };
      } catch (e) {
        logger.debug('Background clipboard write failed:', e);
      }
    }

    const tabId = sender?.tab?.id;
    if (tabId && chrome.scripting) {
      try {
        const [injected] = await chrome.scripting.executeScript({
          target: { tabId },
          func: (t, mime) => {
            const onCopy = (event) => {
              event.preventDefault();
              event.stopImmediatePropagation();
              event.clipboardData.setData(mime, t);
            };
            window.addEventListener('copy', onCopy, true);
            try {
              return document.execCommand('copy');
            } finally {
              window.removeEventListener('copy', onCopy, true);
            }
          },
          args: [textToCopy, mimeType],
        });
        if (injected?.result === true) return { result: null };
      } catch (e) {
        logger.warn('Scripting clipboard fallback failed:', e);
      }
    }

    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(textToCopy);
        return { result: null };
      } catch (e) {
        logger.debug('navigator.clipboard.writeText failed:', e);
      }
    }

    return { error: 'Clipboard API is unavailable in this browser context.' };
  }
}
