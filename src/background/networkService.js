import logger from '../shared/utils/logger.js';
import { base64ToBytes, bytesToBase64 } from '../shared/utils/hash.js';

// Extension messages are capped at 64 MB and base64 adds a third.
const MAX_RESPONSE_BYTES = 32_000_000;
const MAX_REQUEST_BYTES = 32_000_000;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 300_000;
const BINARY_TYPES = new Set(['arraybuffer', 'blob']);

// abort handels for inflight responses
const inflight = new Map();

export function abortCrossOriginRequest(key) {
  const controller = inflight.get(key);
  if (!controller) return false;
  controller.abort('user');
  inflight.delete(key);
  return true;
}

function decodeText(buffer, contentType) {
  const charset = contentType.match(/charset\s*=\s*"?([^";\s]+)/i)?.[1];
  try {
    return new TextDecoder(charset || 'utf-8').decode(buffer);
  } catch {
    return new TextDecoder().decode(buffer);
  }
}

export async function handleCrossOriginXmlhttpRequest(
  details,
  { abortKey, isAllowedUrl = () => true } = {}
) {
  const { settings = {} } = await chrome.storage.local.get('settings');

  if (settings.allowExternalResources === false) {
    return {
      error: 'Cross-origin requests are disabled by a security setting.',
    };
  }

  const { url, method = 'GET', headers, data, dataBase64, dataType, responseType } = details;

  if (!url) {
    logger.error('CodeTweak: Cross-origin request failed: No URL provided.');
    return { error: 'No URL provided.' };
  }
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    return { error: `Invalid URL: ${url}` };
  }
  const upperMethod = String(method).toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(upperMethod)) {
    return { error: `Unsupported method: ${method}` };
  }
  if (headers && (typeof headers !== 'object' || Array.isArray(headers))) {
    return { error: 'Invalid headers.' };
  }
  const body = typeof dataBase64 === 'string' ? base64ToBytes(dataBase64) : data;
  if (body?.length > MAX_REQUEST_BYTES) {
    return { error: 'Request body exceeds 32MB limit.' };
  }

  const requestHeaders = { ...headers };
  const hasHeader = (name) =>
    Object.keys(requestHeaders).some((header) => header.toLowerCase() === name);
  if (dataType && !hasHeader('content-type')) requestHeaders['Content-Type'] = dataType;
  if (details.user && !hasHeader('authorization')) {
    const credentials = new TextEncoder().encode(`${details.user}:${details.password ?? ''}`);
    requestHeaders.Authorization = `Basic ${bytesToBase64(credentials)}`;
  }

  // Like other managers, send the user's cookies unless told not to.
  const requestOptions = {
    method: upperMethod,
    headers: requestHeaders,
    credentials: details.anonymous === true ? 'omit' : 'include',
  };
  if (body && !['GET', 'HEAD'].includes(upperMethod)) requestOptions.body = body;

  const timeoutMs =
    Number.isFinite(details.timeout) && details.timeout > 0
      ? Math.min(details.timeout, MAX_TIMEOUT_MS)
      : DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort('timeout'), timeoutMs);
  requestOptions.signal = controller.signal;
  if (abortKey) inflight.set(abortKey, controller);

  try {
    const response = await fetch(url, requestOptions);

    if (response.url && !isAllowedUrl(response.url)) {
      controller.abort('redirect');
      return { error: 'GM_xmlhttpRequest was redirected to a host not in @connect list.' };
    }

    const responseHeaders = {};
    response.headers.forEach((value, name) => {
      responseHeaders[name] = value;
    });
    const contentType = details.overrideMimeType || response.headers.get?.('content-type') || '';
    const mime = contentType.split(';')[0].trim();

    const result = {
      readyState: 4,
      responseHeaders: Object.entries(responseHeaders)
        .map(([name, value]) => `${name}: ${value}`)
        .join('\r\n'),
      status: response.status,
      statusText: response.statusText,
      finalUrl: response.url,
      mime,
    };

    // handle bianary by converying to base64 string
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_RESPONSE_BYTES) {
      return { error: 'Response exceeds 32MB limit.' };
    }
    if (BINARY_TYPES.has(responseType)) {
      result.responseBase64 = bytesToBase64(buffer);
      result.responseText = '';
      return { result };
    }

    const responseText = decodeText(buffer, contentType);
    result.responseText = responseText;
    if (responseType === 'json') {
      try {
        result.response = JSON.parse(responseText);
      } catch {
        result.response = null;
      }
    } else {
      result.response = responseText;
    }
    return { result };
  } catch (error) {
    if (controller.signal.reason === 'user') {
      return { error: 'Request aborted.' };
    }
    logger.error('CodeTweak: Cross-origin request failed:', {
      error,
      url,
      method,
    });

    let errorMessage = error.message;
    if (error?.name === 'AbortError' || controller.signal.reason === 'timeout') {
      errorMessage = `Request timed out after ${Math.round(timeoutMs / 1000)}s. URL: ${url}`;
    } else if (error instanceof TypeError && error.message === 'Failed to fetch') {
      errorMessage = `Network request failed. This could be due to a CORS issue, network error, or invalid URL. URL: ${url}`;
    }

    return { error: errorMessage };
  } finally {
    clearTimeout(timeoutId);
    if (abortKey) inflight.delete(abortKey);
  }
}
