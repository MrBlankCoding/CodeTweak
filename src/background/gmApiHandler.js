import { handleCrossOriginXmlhttpRequest, abortCrossOriginRequest } from './networkService.js';
import { scriptValuesKey } from '../services/storage/StorageService.js';
import { ClipboardService } from '../services/ClipboardService.js';
import { NotificationService } from '../services/NotificationService.js';
import { DownloadService } from '../services/DownloadService.js';
import { storeScriptError } from './errorLogger.js';
import { scriptMatchesUrl } from '../services/scripts/adapter/scriptNormalizer.js';

export function isHostAllowedByConnect(connect, url, senderUrl) {
  if (!Array.isArray(connect) || connect.length === 0 || connect.includes('*')) return true;
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return connect.some((entry) => {
    const rule = String(entry).trim().toLowerCase();
    if (rule === 'self') {
      try {
        return new URL(senderUrl).hostname.toLowerCase() === host;
      } catch {
        return false;
      }
    }
    const base = rule.replace(/^\*?\./, '');
    return Boolean(base) && (host === base || host.endsWith(`.${base}`));
  });
}

const MAX_VALUE_BYTES = 5_000_000;
const MAX_VALUE_KEYS = 10_000;

const STORAGE_FLAGS = [
  'gmSetValue',
  'gmGetValue',
  'gmDeleteValue',
  'gmListValues',
  'gmAddValueChangeListener',
];

// every action needs its grant set to exactly true
const FLAG_FOR_ACTION = {
  setValue: 'gmSetValue',
  deleteValue: 'gmDeleteValue',
  openInTab: 'gmOpenInTab',
  closeTab: 'gmOpenInTab',
  notification: 'gmNotification',
  setClipboard: 'gmSetClipboard',
  download: 'gmDownload',
  xmlhttpRequest: 'gmXmlhttpRequest',
  xhrAbort: 'gmXmlhttpRequest',
};

// perscript write queue
// avoid race conditions
const valueLocks = new Map();

function withValueLock(key, fn) {
  const previous = valueLocks.get(key) || Promise.resolve();
  const run = previous.then(fn, fn);
  const tail = run.catch(() => {});
  valueLocks.set(key, tail);
  tail.then(() => {
    if (valueLocks.get(key) === tail) valueLocks.delete(key);
  });
  return run;
}

export class GMAPIHandler {
  constructor(scriptId, sender, state) {
    this.scriptId = scriptId;
    this.sender = sender;
    this.script = null;
    this.state = state;
    this.storageKey = scriptValuesKey(scriptId);

    this.clipboardService = new ClipboardService();
    this.notificationService = new NotificationService();
    this.downloadService = new DownloadService();
  }

  async authorize(action, payload = {}) {
    if (typeof this.scriptId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(this.scriptId)) {
      return 'Unknown or invalid script.';
    }
    const { scripts = [] } = await chrome.storage.local.get('scripts');
    const script = (Array.isArray(scripts) ? scripts : []).find((s) => s?.id === this.scriptId);
    if (!script || script.enabled === false) {
      return 'Unknown or disabled script.';
    }

    this.script = script;

    // bind caller to script's targetUrls and @connect list
    const senderUrl = this.sender?.url || this.sender?.tab?.url;
    if (typeof senderUrl === 'string' && senderUrl && !scriptMatchesUrl(script, senderUrl)) {
      return 'Sender tab does not match script targets.';
    }

    if (action === 'getAllValues') {
      return STORAGE_FLAGS.some((flag) => script[flag] === true) ? null : 'Storage not granted.';
    }

    const flag = FLAG_FOR_ACTION[action];
    if (flag && script[flag] !== true) {
      return `API not granted for this script: ${action}.`;
    }
    if (
      action === 'xmlhttpRequest' &&
      !isHostAllowedByConnect(script.connect, payload?.details?.url, senderUrl)
    ) {
      return 'GM_xmlhttpRequest host is not in @connect list.';
    }
    return null;
  }

  async getStorage() {
    const result = await chrome.storage.local.get(this.storageKey);
    const values = result[this.storageKey];
    return values && typeof values === 'object' ? values : {};
  }

  async setStorage(values) {
    await chrome.storage.local.set({ [this.storageKey]: values });
  }

  // intial snapshot of all values for this script
  // used to populate the GM storage API
  async getAllValues() {
    await this.state.push?.subscribe(this.scriptId, this.sender);
    return { result: await this.getStorage() };
  }

  async setValue({ name, value }) {
    if (typeof name !== 'string' || name.length > 256) return { error: 'Invalid value name' };
    let size = 0;
    try {
      size = JSON.stringify(value)?.length ?? 0;
    } catch {
      return { error: 'Value is not serializable' };
    }
    if (size > MAX_VALUE_BYTES) return { error: 'Value exceeds 5MB limit' };

    const outcome = await withValueLock(this.storageKey, async () => {
      const values = await this.getStorage();
      if (!(name in values) && Object.keys(values).length >= MAX_VALUE_KEYS) {
        return { error: `Value store is full (${MAX_VALUE_KEYS} keys max)` };
      }
      const oldValue = values[name];
      values[name] = value;
      await this.setStorage(values);
      return { oldValue };
    });
    if (outcome.error) return outcome;

    this.notifyValueChange({ name, oldValue: outcome.oldValue, newValue: value });
    return { result: null };
  }

  async deleteValue({ name }) {
    if (typeof name !== 'string') return { error: 'Name must be a string' };
    const oldValue = await withValueLock(this.storageKey, async () => {
      const values = await this.getStorage();
      const previous = values[name];
      delete values[name];
      await this.setStorage(values);
      return previous;
    });

    this.notifyValueChange({ name, oldValue, newValue: undefined, deleted: true });
    return { result: null };
  }

  notifyValueChange(change) {
    this.state.push?.broadcastValueChange(this.scriptId, change, this.sender).catch(() => {});
  }

  requestKey(requestId) {
    return `${this.sender?.documentId ?? this.sender?.tab?.id ?? 'unknown'}:${requestId}`;
  }

  async xmlhttpRequest({ details, requestId }) {
    if (!details || typeof details.url !== 'string' || !/^https?:\/\//i.test(details.url)) {
      return { error: `Invalid URL: ${details?.url}` };
    }

    return await handleCrossOriginXmlhttpRequest(details, {
      abortKey: typeof requestId === 'string' ? this.requestKey(requestId) : undefined,
      // A listed host may redirect elsewhere; the script must not see that.
      isAllowedUrl: (url) =>
        isHostAllowedByConnect(
          this.script?.connect,
          url,
          this.sender?.url || this.sender?.tab?.url
        ),
    });
  }

  xhrAbort({ requestId }) {
    if (typeof requestId !== 'string') return { result: false };
    return { result: abortCrossOriginRequest(this.requestKey(requestId)) };
  }

  async notification({ details, callbackId }) {
    const response = await this.notificationService.showNotification(details);
    const notificationId = response?.result?.notificationId;
    if (notificationId && typeof callbackId === 'string') {
      await this.state.push?.trackNotification(
        notificationId,
        this.scriptId,
        callbackId,
        this.sender
      );
    }
    return response;
  }

  async openInTab({ url, options = {}, callbackId }) {
    if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
      return { error: 'Only http(s) URLs may be opened.' };
    }

    const senderTab = this.sender?.tab;
    const createOptions = { url, active: options.active !== false };
    if (options.insert && typeof senderTab?.index === 'number') {
      createOptions.index = senderTab.index + 1;
    }
    if (options.setParent && typeof senderTab?.id === 'number') {
      createOptions.openerTabId = senderTab.id;
    }

    try {
      const tab = await chrome.tabs.create(createOptions);
      if (typeof tab?.id === 'number' && typeof callbackId === 'string') {
        await this.state.push?.trackTab(tab.id, this.scriptId, callbackId, this.sender);
      }
      return { result: { tabId: tab?.id ?? null } };
    } catch (error) {
      return { error: error.message };
    }
  }

  // Only tabs this document opened with GM_openInTab can be closed.
  async closeTab({ callbackId }) {
    const tabId = await this.state.push?.findTab(this.scriptId, callbackId, this.sender);
    if (typeof tabId !== 'number') return { error: 'Tab not found.' };
    await chrome.tabs.remove(tabId);
    return { result: null };
  }

  async setClipboard({ data, type, setupOffscreenDocument }) {
    return await this.clipboardService.setClipboard(
      data,
      this.sender,
      setupOffscreenDocument,
      type
    );
  }

  async download(args) {
    return await this.downloadService.download(args);
  }

  async reportError({ error }) {
    if (!error || typeof error !== 'object') return { error: 'Invalid error payload.' };
    const safe = {
      message: String(error.message ?? 'Unknown error').slice(0, 2000),
      stack: String(error.stack ?? '').slice(0, 10_000),
      timestamp: typeof error.timestamp === 'string' ? error.timestamp : new Date().toISOString(),
      type: typeof error.type === 'string' ? error.type : 'error',
    };
    await storeScriptError(this.scriptId, safe);
    return { result: null };
  }
}
