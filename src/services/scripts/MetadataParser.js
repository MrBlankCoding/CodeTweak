import logger from '../../shared/utils/logger.js';
import { GM_API_DEFINITIONS } from '../../shared/constants/gmApiDefinitions.js';
import {
  normalizeMatchPattern,
  isValidMatchPattern,
  hostGlobToRegexSource,
  normalizeRunAt,
} from '../../shared/utils/urls.js';

// Map classic style to ours
function buildGrantToApiMapping() {
  const grantToGmApi = {};

  Object.values(GM_API_DEFINITIONS).forEach((api) => {
    // Original GM style
    grantToGmApi[api.tmName] = api.el;

    // Modern GM
    if (api.tmName !== 'unsafeWindow') {
      const modernName = api.tmName.replace('GM_', 'GM.');
      grantToGmApi[modernName] = api.el;
    }
  });

  // GM4 spellings that differ from the GM_ names.
  grantToGmApi['GM.xmlHttpRequest'] = 'gmXmlhttpRequest';
  grantToGmApi['GM.getResourceUrl'] = 'gmGetResourceURL';

  for (const prefix of ['GM_', 'GM.']) {
    grantToGmApi[`${prefix}getValues`] = 'gmGetValue';
    grantToGmApi[`${prefix}setValues`] = 'gmSetValue';
    grantToGmApi[`${prefix}deleteValues`] = 'gmDeleteValue';
  }

  return grantToGmApi;
}

function parseRegexRule(value) {
  const match = String(value).match(/^\/(.+)\/([a-z]*)$/i);
  if (!match) return null;
  try {
    new RegExp(match[1]);
    return match[1];
  } catch {
    return null;
  }
}

const RESERVED_KEYS = new Set([
  'gmApis',
  'matches',
  'includeRegexes',
  'excludes',
  'excludeMatches',
  'requires',
  'resources',
  'injectInto',
  'runAt',
  '__proto__',
]);

function parseUserScriptMetadata(content) {
  const metadata = {
    gmApis: {},
  };

  const grantToGmApi = buildGrantToApiMapping();

  const metaMatch = content.match(/==UserScript==([\s\S]*?)==\/UserScript==/);
  if (!metaMatch) return metadata;

  const metaBlock = metaMatch[1];
  const lines = metaBlock.split('\n').filter((line) => line.trim());

  for (const line of lines) {
    const match = line.match(/@([\w-]+)(?:\s+(.*\S))?\s*$/);
    if (!match) continue;

    const [, key, rawValue] = match;
    const value = rawValue ?? '';

    // Flag-style keys that take no value.
    if (key.toLowerCase() === 'noframes') {
      metadata.noframes = true;
      continue;
    }
    if (!value) continue;

    switch (key.toLowerCase()) {
      case 'match':
      case 'include': {
        const trimmed = value.trim();
        const regex = key.toLowerCase() === 'include' ? parseRegexRule(trimmed) : null;
        if (regex) {
          if (!metadata.includeRegexes) metadata.includeRegexes = [];
          metadata.includeRegexes.push(regex);
          break;
        }

        if (key.toLowerCase() === 'include' && /^\*[^:]+$/.test(trimmed)) {
          const source = trimmed.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
          metadata.includeRegexes = [...(metadata.includeRegexes || []), `^${source}$`];
          break;
        }
        if (!metadata.matches) metadata.matches = [];
        const normalized = normalizeMatchPattern(trimmed);
        const usable = isValidMatchPattern(normalized) || hostGlobToRegexSource(normalized);
        if (usable && !metadata.matches.includes(normalized)) {
          metadata.matches.push(normalized);
        }
        break;
      }

      case 'exclude-match': {
        if (!metadata.excludeMatches) metadata.excludeMatches = [];
        const pattern = normalizeMatchPattern(value.trim());
        if (!metadata.excludeMatches.includes(pattern)) metadata.excludeMatches.push(pattern);
        break;
      }

      case 'exclude': {
        if (!metadata.excludes) metadata.excludes = [];
        const trimmed = value.trim();
        if (!metadata.excludes.includes(trimmed)) metadata.excludes.push(trimmed);
        break;
      }

      case 'connect': {
        if (!metadata.connect) metadata.connect = [];
        const host = value.trim().toLowerCase();
        if (host && !metadata.connect.includes(host)) metadata.connect.push(host);
        break;
      }

      case 'inject-into': {
        const mode = value.trim().toLowerCase();
        if (['page', 'content', 'auto'].includes(mode)) {
          metadata.injectInto = { page: 'main', content: 'isolated', auto: 'default' }[mode];
        }
        break;
      }

      case 'require': {
        if (!metadata.requires) metadata.requires = [];
        const trimmed = value.trim();
        if (/^https:\/\//i.test(trimmed)) {
          metadata.requires.push(trimmed);
        } else if (/^http:\/\//i.test(trimmed)) {
          const upgraded = trimmed.replace(/^http:/i, 'https:');
          metadata.requires.push(upgraded);
          logger.warn(`CodeTweak: Upgrading @require URL to HTTPS: "${trimmed}"`);
        } else {
          logger.warn(`CodeTweak: Dropping @require with unsupported URL: "${trimmed}"`);
        }
        break;
      }

      case 'resource': {
        if (!metadata.resources) metadata.resources = [];
        const urlMatch = value.match(/(https?:\/\/[^)\s]+)/);
        if (urlMatch) {
          const url = urlMatch[0];
          const name = value.substring(0, urlMatch.index).trim().split(/\s+/)[0];
          if (name) {
            metadata.resources.push({ name, url });
          } else {
            logger.warn(`CodeTweak: Could not parse @resource, no name found for URL: ${url}`);
          }
        } else {
          logger.warn(`CodeTweak: Could not parse @resource, no valid URL found in: "${value}"`);
        }
        break;
      }

      case 'run-at':
        metadata.runAt = value;
        break;

      case 'grant': {
        const grantValue = value.trim();
        if (grantValue === 'none') {
          metadata.gmApis = {};
        } else if (grantValue === 'unsafeWindow') {
          metadata.gmApis.unsafeWindow = true;
        } else {
          const apiFlag = grantToGmApi[grantValue];
          if (apiFlag) {
            metadata.gmApis[apiFlag] = true;
          }
        }
        break;
      }

      case 'license':
        metadata.license = value.trim();
        break;

      case 'icon':
        metadata.icon = value.trim();
        break;

      default:
        if (!RESERVED_KEYS.has(key)) metadata[key] = value;
    }
  }

  return metadata;
}

function extractMetadataBlock(content) {
  const match = content.match(/==UserScript==([\s\S]*?)==\/UserScript==/);
  return match ? match[0] : null;
}

function buildApiToGrantMapping() {
  const apiToGrant = {};

  Object.values(GM_API_DEFINITIONS).forEach((api) => {
    apiToGrant[api.el] = api.tmName;
  });

  return apiToGrant;
}

const gmApiFlagToGrant = buildApiToGrantMapping();

const INJECT_INTO_NAMES = { main: 'page', isolated: 'content' };

function findMetadataBlock(code) {
  const match = String(code ?? '').match(
    /\/\/[ \t]*==UserScript==[\s\S]*?\/\/[ \t]*==\/UserScript==/
  );
  return match ? match[0] : null;
}

function updateMetadataBlock(block, script) {
  const lines = block.split(/\r?\n/);
  const footer = lines.pop();
  const keyOf = (line) => line.match(/^\s*\/\/\s*@([\w-]+)(?=\s|$)/)?.[1].toLowerCase();
  const parseLine = (line) => parseUserScriptMetadata(`==UserScript==\n${line}\n==/UserScript==`);
  const format = (key, value) => `// @${key.padEnd(12)} ${value}`;

  const setScalar = (key, value, fallback) => {
    const index = lines.findIndex((line) => keyOf(line) === key);
    if (index === -1) {
      if (value && value !== fallback) lines.push(format(key, value));
      return;
    }
    const current = lines[index].match(/@[\w-]+\s*(.*?)\s*$/)[1];
    if (current === value) return;
    if (value)
      lines[index] = lines[index].replace(
        /(@[\w-]+)(\s*).*$/,
        (_, k, gap) => `${k}${gap || ' '}${value}`
      );
    else lines.splice(index, 1);
  };

  // `identify` gives a line's identity, or null for lines to leave alone.
  const setList = (keys, wanted, identify) => {
    const missing = new Map(wanted.map(({ id, text }) => [id, text]));
    let last = -1;
    for (let i = 0; i < lines.length; i++) {
      if (!keys.includes(keyOf(lines[i]))) continue;
      const id = identify(lines[i]);
      if (id !== null && !wanted.some((item) => item.id === id)) {
        lines.splice(i--, 1);
        continue;
      }
      missing.delete(id);
      last = i;
    }
    const additions = [...missing.values()].map((text) => format(keys[0], text));
    lines.splice(last === -1 ? lines.length : last + 1, 0, ...additions);
  };

  setScalar('name', script.name);
  setScalar('version', script.version, '1.0.0');
  setScalar('description', script.description);
  setScalar('author', script.author, 'Anonymous');
  setScalar('icon', script.icon);
  setScalar('license', script.license);

  const currentRunAt = normalizeRunAt(parseLine(lines.join('\n')).runAt, 'document_idle');
  if (script.runAt && script.runAt !== currentRunAt) {
    setScalar('run-at', String(script.runAt).replace(/_/g, '-'));
  }
  const currentInject = parseLine(lines.join('\n')).injectInto || 'default';
  if ((script.injectInto || 'default') !== currentInject) {
    setScalar('inject-into', INJECT_INTO_NAMES[script.injectInto]);
  }

  setList(
    ['match', 'include'],
    (script.targetUrls || []).map((url) => ({ id: normalizeMatchPattern(url), text: url })),
    (line) => parseLine(line).matches?.[0] ?? null
  );
  setList(
    ['require'],
    (script.requires || []).map((url) => ({ id: url, text: url })),
    (line) => parseLine(line).requires?.[0] ?? null
  );
  const resourceId = ({ name, url }) => `${name} ${url}`;
  setList(
    ['resource'],
    (script.resources || []).map((res) => ({ id: resourceId(res), text: resourceId(res) })),
    (line) => {
      const [resource] = parseLine(line).resources || [];
      return resource ? resourceId(resource) : null;
    }
  );

  const grants = Object.keys(gmApiFlagToGrant).filter((flag) => script[flag]);
  const hadGrants = lines.some((line) => keyOf(line) === 'grant');
  setList(
    ['grant'],
    grants.map((flag) => ({ id: flag, text: gmApiFlagToGrant[flag] })),
    (line) => {
      if (/@grant\s+none\s*$/.test(line)) return grants.length > 0 ? 'none' : null;
      return Object.keys(parseLine(line).gmApis)[0] ?? null;
    }
  );
  if (hadGrants && !lines.some((line) => keyOf(line) === 'grant')) {
    lines.push(format('grant', 'none'));
  }

  return [...lines, footer].join('\n');
}

function applyMetadata(code, script) {
  const block = findMetadataBlock(code);
  if (!block) return `${buildMetadata(script)}\n\n${code}`;
  return code.replace(block, () => updateMetadataBlock(block, script));
}

function buildMetadata(script, useModernStyle = false) {
  const lines = [];
  lines.push('// ==UserScript==');

  const push = (key, value) => {
    if (Array.isArray(value)) {
      value.forEach((v) => lines.push(`// @${key.padEnd(10)} ${v}`));
    } else if (value !== undefined && value !== null && value !== '') {
      lines.push(`// @${key.padEnd(10)} ${value}`);
    }
  };

  push('name', script.name || 'Untitled Script');
  push('namespace', script.namespace || 'https://codetweak.local'); // Need this domain
  push('version', script.version || '1.0.0');
  push('description', script.description || '');
  push('author', script.author || 'Anonymous');
  push('icon', script.icon);

  const matches = script.matches || script.targetUrls;
  if (matches && matches.length) {
    matches.forEach((pattern) => push('match', pattern));
  }
  (script.includeRegexes || []).forEach((source) => push('include', `/${source}/`));
  (script.excludes || []).forEach((rule) => push('exclude', rule));
  (script.excludeMatches || []).forEach((rule) => push('exclude-match', rule));
  (script.connect || []).forEach((host) => push('connect', host));
  if (script.noframes) lines.push('// @noframes');

  const runAt = script.runAt || script.suggestedRunAt;
  if (runAt) {
    push('run-at', String(runAt).replace(/_/g, '-'));
  }

  push('inject-into', INJECT_INTO_NAMES[script.injectInto]);
  push('updateURL', script.updateURL);
  push('downloadURL', script.downloadURL);

  if (script.requires && script.requires.length) {
    script.requires.forEach((url) => push('require', url));
  }

  if (script.resources && script.resources.length) {
    script.resources.forEach((r) => push('resource', `${r.name} ${r.url}`));
  }

  // Grants: accept flat script[flag] or nested script.gmApis[flag].
  const grants = [];
  let anyApiSelected = false;
  Object.keys(gmApiFlagToGrant).forEach((flag) => {
    if (script[flag] || script.gmApis?.[flag]) {
      let grantName = gmApiFlagToGrant[flag];
      if (useModernStyle && grantName !== 'unsafeWindow') {
        grantName = grantName.replace('GM_', 'GM.');
      }
      grants.push(grantName);
      anyApiSelected = true;
    }
  });

  if (!anyApiSelected) {
    push('grant', 'none');
  } else {
    grants.forEach((g) => push('grant', g));
  }

  if (script.license) {
    push('license', script.license);
  }

  lines.push('// ==/UserScript==');
  return lines.join('\n');
}

const GM_API_FLAGS = Object.values(GM_API_DEFINITIONS).map((api) => api.el);

// maps classic GM names to our flags
function scriptFieldsFromMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') return {};
  const fields = {};
  for (const key of ['name', 'version', 'description', 'author', 'namespace', 'license', 'icon']) {
    if (typeof metadata[key] === 'string' && metadata[key].trim()) {
      fields[key] = metadata[key].trim();
    }
  }
  if (Array.isArray(metadata.matches) && metadata.matches.length > 0) {
    fields.targetUrls = [...metadata.matches];
  }
  const runAt = normalizeRunAt(metadata.runAt);
  if (runAt) fields.runAt = runAt;
  fields.requires = Array.isArray(metadata.requires) ? [...metadata.requires] : [];
  fields.resources = Array.isArray(metadata.resources) ? [...metadata.resources] : [];
  fields.excludes = Array.isArray(metadata.excludes) ? [...metadata.excludes] : [];
  fields.excludeMatches = Array.isArray(metadata.excludeMatches)
    ? [...metadata.excludeMatches]
    : [];
  fields.includeRegexes = Array.isArray(metadata.includeRegexes)
    ? [...metadata.includeRegexes]
    : [];
  fields.noframes = metadata.noframes === true;
  // No @connect means "any host" (legacy behaviour), so clear stale lists.
  fields.connect = Array.isArray(metadata.connect) ? [...metadata.connect] : undefined;
  if (metadata.injectInto) fields.injectInto = metadata.injectInto;
  for (const key of ['updateURL', 'downloadURL']) {
    if (typeof metadata[key] === 'string' && metadata[key].trim()) {
      fields[key] = metadata[key].trim();
    }
  }
  const grants = metadata.gmApis || {};
  for (const flag of GM_API_FLAGS) {
    fields[flag] = grants[flag] === true;
  }
  return fields;
}

export {
  parseUserScriptMetadata,
  extractMetadataBlock,
  findMetadataBlock,
  applyMetadata,
  buildMetadata,
  scriptFieldsFromMetadata,
  GM_API_FLAGS,
};
