import logger from './logger.js';
import { GM_API_DEFINITIONS } from '../constants/gmApiDefinitions.js';

const GM_API_FLAGS = Object.values(GM_API_DEFINITIONS).map((api) => api.el);

// `*` matches any characters; everything else is literal.
function matchesWildcard(text, pattern) {
  const parts = pattern.split('*');
  if (parts.length === 1) return text === pattern;
  const first = parts.shift();
  const last = parts.pop();
  const end = text.length - last.length;
  if (end < first.length || !text.startsWith(first) || !text.endsWith(last)) return false;
  let position = first.length;
  for (const part of parts) {
    const index = text.indexOf(part, position);
    if (index === -1 || index + part.length > end) return false;
    position = index + part.length;
  }
  return true;
}

export function urlMatchesPattern(url, pattern) {
  try {
    if (!url || !pattern) return false;
    const { protocol, hostname, port, pathname, search } = new URL(url);
    const scheme = protocol.slice(0, -1);

    const normalized = normalizeMatchPattern(pattern);
    if (normalized === '<all_urls>') return ['http', 'https', 'file', 'ftp'].includes(scheme);

    const parts = normalized.match(/^([^:]+):\/\/([^/]*)(\/.*)$/);
    if (!parts) return false;
    const [, patternScheme, patternAuthority, patternPath] = parts;

    if (patternScheme === '*' ? !/^https?$/.test(scheme) : patternScheme !== scheme) return false;

    const [, patternHost, patternPort] = patternAuthority
      .toLowerCase()
      .match(/^(.*?)(?::(\d+|\*))?$/);
    if (patternPort && patternPort !== '*') {
      const defaultPort = { http: '80', https: '443' }[scheme];
      if (patternPort !== (port || defaultPort)) return false;
    }
    if (patternHost.startsWith('*.')) {
      const domain = patternHost.slice(2);
      if (hostname !== domain && !hostname.endsWith(`.${domain}`)) return false;
    } else if (patternHost !== '*' && patternHost !== hostname) {
      return false;
    }

    const path = pathname + search;
    // Chrome also lets "/docs/*" match "/docs" itself.
    return matchesWildcard(path, patternPath) || patternPath === `${path}/*`;
  } catch (e) {
    logger.warn('URL matching error:', e);
    return false;
  }
}

// "http://google.com" -> "http://google.com/*"
// Any non-standard scheme containing "*" (Tampermonkey "http*" etc.)
// maps to "*" which chrome.userScripts.register rejects otherwise ("Invalid scheme").
const VALID_MATCH_SCHEMES = new Set(['*', 'http', 'https', 'file', 'ftp']);

export function normalizeMatchPattern(pattern) {
  if (!pattern || typeof pattern !== 'string') return pattern;
  const trimmed = pattern.trim();
  if (trimmed === '<all_urls>') return trimmed;

  try {
    let normalized = trimmed;
    if (!normalized.includes('://')) {
      normalized = '*://' + normalized;
    }

    const sep = normalized.indexOf('://');
    if (sep === -1) return normalized;
    let scheme = normalized.slice(0, sep).trim().toLowerCase();
    const rest = normalized.slice(sep + 3);
    if (!rest) return normalized;

    if (!VALID_MATCH_SCHEMES.has(scheme) && scheme.includes('*')) {
      scheme = '*';
    }

    const slashIndex = rest.indexOf('/');
    if (slashIndex === -1) {
      return `${scheme}://${rest}/*`;
    }
    return `${scheme}://${rest}`;
  } catch {
    return pattern;
  }
}

export function isValidMatchPattern(pattern) {
  if (pattern === '<all_urls>') return true;
  if (!pattern || typeof pattern !== 'string') return false;
  const sep = pattern.indexOf('://');
  if (sep === -1) return false;
  const scheme = pattern.slice(0, sep).toLowerCase();
  const rest = pattern.slice(sep + 3);
  if (!VALID_MATCH_SCHEMES.has(scheme) || !rest) return false;
  const slashIndex = rest.indexOf('/');
  if (slashIndex === -1) return false;
  // Browsers only allow a wildcard as the whole host or its first label, and
  // one invalid pattern makes them reject the script altogether.
  const host = rest.slice(0, slashIndex).replace(/:(?:\d+|\*)$/, '');
  return host === '*' || /^(?:\*\.)?[^*]+$/.test(host);
}

const escapeRegex = (text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

// Other managers accept host wildcards browsers don't ("https://www.google.*/*")
// and a ".tld" suffix. Those become a regex source; anything else gives null.
export function hostGlobToRegexSource(pattern) {
  const match = normalizeMatchPattern(pattern)?.match?.(/^([^:]+):\/\/([^/]+)(\/.*)$/);
  if (!match) return null;
  const [, scheme, host, path] = match;
  const hasTld = /\.tld$/i.test(host);
  if (!VALID_MATCH_SCHEMES.has(scheme) || (!hasTld && isValidMatchPattern(match[0]))) return null;
  const schemeSource = scheme === '*' ? 'https?' : scheme;
  const bareHost = hasTld ? host.slice(0, -4) : host;
  const hostSource = bareHost
    .split('*.')
    .map((part) => escapeRegex(part).replace(/\*/g, '[^/]*'))
    .join('(?:[^/]*\\.)?');
  const pathSource = escapeRegex(path).replace(/\*/g, '.*');
  return `^${schemeSource}://${hostSource}${hasTld ? '(?:\\.[a-z0-9-]+){1,2}' : ''}(?::\\d+)?${pathSource}(?:#.*)?$`;
}

export function generateUrlMatchPattern(baseUrl, scope = 'domain') {
  try {
    if (!baseUrl) return null;
    if (!/^https?:\/\//i.test(baseUrl)) {
      baseUrl = 'https://' + baseUrl.replace(/^\/*/, '');
    }
    const { protocol, hostname, pathname, search } = new URL(baseUrl);

    const scheme = protocol.replace(':', '');

    let hostPart = hostname;
    switch (scope) {
      case 'exact':
        // Only this address. Without a path, normalization would widen it to the whole site.
        return `${scheme}://${hostPart}${pathname || '/'}${search}`;
      case 'domain':
        return `${scheme}://${hostPart}/*`;
      case 'subdomain': {
        const parts = hostPart.split('.');
        if (parts.length > 2) {
          hostPart = parts.slice(-2).join('.');
        }
        return `${scheme}://*.${hostPart}/*`;
      }
      default:
        return `${scheme}://${hostPart}/*`;
    }
  } catch (e) {
    logger.warn('Failed to generate match pattern:', e);
    return null;
  }
}

const VALID_RUN_AT = new Set(['document_start', 'document_end', 'document_idle']);

// "document-end" -> "document_end"; unknown values give `fallback`.
export function normalizeRunAt(runAt, fallback = null) {
  if (!runAt) return fallback;
  const normalized = String(runAt).trim().replace(/-/g, '_');
  if (normalized === 'document_body') return 'document_end';
  return VALID_RUN_AT.has(normalized) ? normalized : fallback;
}

export function formatRunAt(runAt) {
  const map = {
    document_start: 'Start',
    document_end: 'DOM',
    document_idle: 'Load',
  };
  return map[runAt] || runAt || 'Load';
}

export function getScriptDescription(script) {
  const features = [];

  const gmApiCount = GM_API_FLAGS.filter((flag) => script[flag] === true).length;
  if (gmApiCount > 0) {
    features.push(`${gmApiCount} GM API${gmApiCount > 1 ? 's' : ''}`);
  }

  const resourceCount = Array.isArray(script.resources) ? script.resources.length : 0;
  if (resourceCount > 0) {
    features.push(`${resourceCount} Resource${resourceCount > 1 ? 's' : ''}`);
  }

  const requireCount = Array.isArray(script.requires) ? script.requires.length : 0;
  if (requireCount > 0) {
    features.push(`${requireCount} Lib${requireCount > 1 ? 's' : ''}`);
  }

  if (features.length === 0) return 'Basic';
  return features.join(' • ');
}

export function formatUrlPattern(pattern) {
  if (!pattern) return 'All sites';
  let display = pattern.replace(/^https?:\/\//, '');
  display = display.replace(/^\*\./, '');
  display = display.replace(/\/\*$/, '');
  if (display.length > 30) {
    display = display.substring(0, 27) + '...';
  }

  return display;
}

export function isValidWebpage(url) {
  if (!url) return false;

  const restrictedPatterns =
    /^(?:(?:chrome|edge|file|resource):\/\/|(?:about|view-source|chrome-extension|moz-extension):)/i;

  return !restrictedPatterns.test(url);
}
