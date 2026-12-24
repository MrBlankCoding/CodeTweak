import logger from '../shared/utils/logger.js';
import {
  buildMetadata,
  extractMetadataBlock,
  parseUserScriptMetadata,
  scriptFieldsFromMetadata,
} from '../services/scripts/MetadataParser.js';
import {
  updateWebsiteFilterOptions,
  updateScriptsList,
  showNotification,
  openUpdateReviewModal,
} from './dashboard-ui.js';
import { applyTranslations, getMessageSync } from '../shared/utils/i18n.js';
import { hashCode } from '../shared/utils/hash.js';
import { storageService as ScriptManager } from '../services/storage/StorageService.js';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return 'unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function updateStorageInfo() {
  const usageText = document.getElementById('storageUsageText');
  const warningBanner = document.getElementById('storageWarningBanner');
  const warningText = document.getElementById('storageWarningText');

  try {
    const chrome_ = globalThis.browser ?? globalThis.chrome;
    const bytes = await chrome_.storage.local.getBytesInUse(null);
    const { scripts = [] } = await chrome_.storage.local.get('scripts');
    if (usageText) {
      const count = Array.isArray(scripts) ? scripts.length : 0;
      usageText.textContent = `Storage in use: ${formatBytes(bytes)} · ${count} script${
        count === 1 ? '' : 's'
      }`;
    }
  } catch (error) {
    logger.error('Failed to read storage usage:', error);
    if (usageText) usageText.textContent = 'Storage usage unavailable.';
  }

  try {
    const { storageWarning = null } = await (
      globalThis.browser ?? globalThis.chrome
    ).storage.local.get('storageWarning');
    if (warningBanner) {
      warningBanner.style.display = storageWarning?.message ? 'flex' : 'none';
    }
    if (warningText && storageWarning?.message) {
      warningText.textContent = storageWarning.message;
    }
  } catch (error) {
    logger.error('Failed to read storage warning:', error);
  }
}

async function dismissStorageWarning() {
  try {
    await (globalThis.browser ?? globalThis.chrome).storage.local.remove('storageWarning');
  } catch (error) {
    logger.warn('Failed to dismiss storage warning:', error);
  }
  await updateStorageInfo();
}

async function sendToBackground(action, data = {}) {
  const api = globalThis.browser ?? globalThis.chrome;
  const response = await api.runtime.sendMessage({ action, ...data });
  if (response?.error) throw new Error(response.error);
  return response;
}

function describeUpdateCheck({ updated, blocked, failed, checked }) {
  if (checked === 0) return 'None of your scripts have an update address.';
  const parts = [];
  if (updated.length) parts.push(`${updated.length} updated`);
  if (blocked.length) parts.push(`${blocked.length} waiting for review`);
  if (failed.length) parts.push(`${failed.length} couldn't be checked`);
  return parts.length ? `Update check: ${parts.join(', ')}.` : 'All scripts are up to date.';
}

async function checkForUpdates(button) {
  if (button) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  }
  try {
    const result = await sendToBackground('checkForUpdates');
    const type = result.failed.length || result.blocked.length ? 'warning' : 'success';
    showNotification(describeUpdateCheck(result), type);
    await refreshDashboard();
  } catch (error) {
    logger.error('Update check failed:', error);
    showNotification(error.message || 'Update check failed.', 'error');
  } finally {
    if (button) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }
}

async function reviewUpdate(scriptId) {
  try {
    const script = await ScriptManager.getScript(scriptId);
    if (!script?.updateInfo?.pendingVersion) {
      showNotification('No pending update for this script.', 'warning');
      return;
    }
    openUpdateReviewModal(script, () => sendToBackground('previewScriptUpdate', { scriptId }));
  } catch (error) {
    logger.error('Error opening update review:', error);
    showNotification('Failed to open update review.', 'error');
  }
}

async function decideScriptUpdate(scriptId, approve, codeHash) {
  const type = approve ? 'applyScriptUpdate' : 'rejectScriptUpdate';
  try {
    await sendToBackground(type, { scriptId, codeHash });
    showNotification(
      approve ? 'Update applied.' : 'Update discarded.',
      approve ? 'success' : 'info'
    );
  } catch (error) {
    logger.error(`Error with ${type}:`, error);
    showNotification(error.message || 'Update action failed.', 'error');
    throw error;
  } finally {
    await refreshDashboard();
  }
}

async function loadScripts(elements, state) {
  try {
    const scripts = await ScriptManager.getAllScripts();
    state.allScripts = scripts;

    updateWebsiteFilterOptions(state.allScripts, elements.filters.websiteFilter);
    filterScripts(elements, state);
  } catch (error) {
    logger.error('Error loading scripts:', error);
    showNotification('Error loading scripts', 'error');
  }
}

function filterScripts(elements, state) {
  if (!elements.scriptsList) return;

  const searchTerm = (elements.filters.scriptSearch?.value || '').toLowerCase();
  const websiteValue = elements.filters.websiteFilter?.value || '';
  const statusValue = elements.filters.statusFilter?.value || '';
  const runAtFilterValue = elements.filters.runAtFilter?.value || '';

  const filteredScripts = (Array.isArray(state.allScripts) ? state.allScripts : [])
    .filter((script) => {
      if (!script || typeof script !== 'object') return false;
      if (
        searchTerm &&
        !String(script.name ?? '')
          .toLowerCase()
          .includes(searchTerm)
      ) {
        return false;
      }
      if (websiteValue) {
        const matchesWebsite = (script.targetUrls || []).some((url) => {
          try {
            return new URL(url).hostname === websiteValue;
          } catch {
            return url === websiteValue;
          }
        });
        if (!matchesWebsite) return false;
      }
      if (statusValue) {
        const isEnabled = statusValue === 'enabled';
        if (script.enabled !== isEnabled) return false;
      }
      if (runAtFilterValue && script.runAt !== runAtFilterValue) return false;

      return true;
    })
    .sort((a, b) => Number(Boolean(b.enabled)) - Number(Boolean(a.enabled)));

  updateScriptsList(filteredScripts, elements);
}

async function toggleScript(scriptId, enabled) {
  try {
    const result = await ScriptManager.toggleScript(scriptId, enabled);
    if (result.success) {
      showNotification(`Script ${enabled ? 'enabled' : 'disabled'}`, 'success');
      await refreshDashboard();
    }
  } catch (error) {
    logger.error('Error toggling script:', error);
    showNotification('Error toggling script', 'error');
  }
}

function editScript(scriptId) {
  window.location.href = ScriptManager.getEditorUrl(scriptId);
}

async function deleteScript(scriptId) {
  if (!confirm('Are you sure you want to delete this script?')) {
    return;
  }

  try {
    if (!(await ScriptManager.deleteScript(scriptId))) throw new Error('Delete failed');
    showNotification('Script deleted', 'success');
    await refreshDashboard();
  } catch (error) {
    logger.error('Error deleting script:', error);
    showNotification('Error deleting script', 'error');
  }
}

async function clearScriptData(scriptId) {
  if (
    !confirm(
      'Delete all values this script has saved? This cannot be undone. Reload open pages afterwards.'
    )
  ) {
    return;
  }

  try {
    await ScriptManager.clearScriptValues(scriptId);
    showNotification('Stored data cleared', 'success');
  } catch (error) {
    logger.error('Error clearing script data:', error);
    showNotification('Error clearing stored data', 'error');
  }
}

const DEFAULT_SETTINGS = {
  enableAllScripts: true,
  showNotifications: true,
  enhancedDebugging: false,
  allowExternalResources: true,
  confirmFirstRun: false,
  accentColor: '#61afef',
  language: 'auto',
};

function fillSettingsForm(settingsElements, settings) {
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const element = settingsElements[key === 'language' ? 'languageSelector' : key];
    if (!element) continue;
    if (element.type === 'checkbox') element.checked = settings[key];
    else element.value = settings[key];
  }
}

// Fills the form with the defaults; like any other change, Save applies them.
function resetSettingsForm(settingsElements) {
  fillSettingsForm(settingsElements, DEFAULT_SETTINGS);
}

// Turns a dropped .user.js file into a script record.
async function buildImportedScript(code, fileName, enabled) {
  const metadata = parseUserScriptMetadata(code);
  const fields = scriptFieldsFromMetadata(metadata);
  const now = new Date().toISOString();
  return {
    ...fields,
    name: fields.name || fileName.replace(/\.(txt|js)$/i, '') || 'Imported Script',
    author: fields.author || 'Anonymous',
    description: fields.description || '',
    version: fields.version || '1.0.0',
    // A regex @include says where to run; only a file with no rules at all
    // falls back to every site.
    targetUrls: fields.targetUrls || (fields.includeRegexes?.length ? [] : ['*://*/*']),
    code,
    runAt: fields.runAt || 'document_end',
    enabled,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    upstreamHash: await hashCode(code),
  };
}

async function loadSettings(settingsElements) {
  try {
    applyTheme();
    const { settings = {} } = await chrome.storage.local.get('settings');

    const merged = { ...DEFAULT_SETTINGS, ...settings };
    fillSettingsForm(settingsElements, merged);
    if (Object.keys(DEFAULT_SETTINGS).some((key) => settings[key] === undefined)) {
      await chrome.storage.local.set({ settings: merged });
    }
  } catch (error) {
    logger.error('Error loading settings:', error);
    showNotification('Error loading settings', 'error');
  }
}

async function saveSettings(settingsElements) {
  try {
    const settings = {};

    // get values from elements
    Object.keys(settingsElements).forEach((key) => {
      const element = settingsElements[key];
      if (element) {
        if (element.type === 'color') {
          settings[key] = element.value;
        } else if (element.tagName === 'SELECT') {
          settings[key === 'languageSelector' ? 'language' : key] = element.value;
        } else {
          settings[key] = element.checked;
        }
      }
    });

    await chrome.storage.local.set({ settings });
    chrome.runtime.sendMessage({ action: 'settingsUpdated' });

    applyTheme();

    await applyTranslations();
    showNotification(getMessageSync('settingsSaved'), 'success');
  } catch (error) {
    logger.error('Error saving settings:', error);
    showNotification('Failed to save settings: ' + error.message, 'error');
  }
}

// refresh dash
async function refreshDashboard() {
  const elements = {
    scriptsList: document.getElementById('scriptsList'),
    emptyState: document.getElementById('emptyState'),
    filters: {
      websiteFilter: document.getElementById('websiteFilter'),
      scriptSearch: document.getElementById('scriptSearch'),
      statusFilter: document.getElementById('statusFilter'),
      runAtFilter: document.getElementById('runAtFilter'),
    },
  };

  const { scripts = [] } = await chrome.storage.local.get('scripts');
  const state = { allScripts: scripts };

  updateWebsiteFilterOptions(scripts, elements.filters.websiteFilter);
  filterScripts(elements, state);
}

function exportScript(script) {
  try {
    const code = script.code || '';
    const hasMetadata = !!extractMetadataBlock(code);
    const metadata = hasMetadata ? '' : buildMetadata(script);
    const content = hasMetadata ? code : `${metadata}\n\n${code}`;

    const fileNameSafe =
      (script.name || 'script')
        .replace(/[^a-z0-9_-]+/gi, '_')
        .replace(/_{2,}/g, '_')
        .replace(/^_|_$/g, '') || 'script';

    const blob = new Blob([content], {
      type: 'text/javascript;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileNameSafe}.user.js`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showNotification('Script exported', 'success');
  } catch (error) {
    logger.error('Export failed:', error);
    showNotification('Export failed', 'error');
  }
}

window.editScript = editScript;
window.exportScript = exportScript;
window.toggleScript = toggleScript;
window.deleteScript = deleteScript;
window.clearScriptData = clearScriptData;
window.refreshDashboard = refreshDashboard;
window.reviewUpdate = reviewUpdate;
window.decideScriptUpdate = decideScriptUpdate;
window.dismissStorageWarning = dismissStorageWarning;
window.updateStorageInfo = updateStorageInfo;

export {
  loadScripts,
  filterScripts,
  toggleScript,
  editScript,
  deleteScript,
  clearScriptData,
  loadSettings,
  saveSettings,
  resetSettingsForm,
  buildImportedScript,
  checkForUpdates,
  refreshDashboard,
  exportScript,
  updateStorageInfo,
  dismissStorageWarning,
};
