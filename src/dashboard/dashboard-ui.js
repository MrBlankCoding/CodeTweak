import logger from '../shared/utils/logger.js';
import { formatUrlPattern, formatRunAt } from '../shared/utils/urls.js';
import { createIcon } from '../shared/utils/icons.js';
import { collapseUnchanged, diffLines } from '../shared/utils/lineDiff.js';

// Global functions available from dashboard-logic.js via window object
/* global toggleScript, editScript, deleteScript, reviewUpdate, clearScriptData, decideScriptUpdate */

function setupTabs(navItems, tabContents) {
  if (!navItems) return;

  navItems.forEach((tab) => {
    tab.addEventListener('click', () => {
      navItems.forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tabContents.forEach((c) => c.classList.remove('active'));
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      const tabId = `${tab.getAttribute('data-tab')}-tab`;
      document.getElementById(tabId)?.classList.add('active');
    });
  });
}

function updateWebsiteFilterOptions(scripts, websiteFilter) {
  if (!websiteFilter) return;

  try {
    const websites = new Set();

    for (const script of scripts) {
      for (const url of script.targetUrls || []) {
        try {
          websites.add(new URL(url).hostname);
        } catch {
          websites.add(url);
        }
      }
    }

    while (websiteFilter.firstChild) {
      websiteFilter.removeChild(websiteFilter.firstChild);
    }

    const allOption = document.createElement('option');
    allOption.value = '';
    allOption.textContent = 'All Websites';
    websiteFilter.appendChild(allOption);

    Array.from(websites)
      .sort()
      .forEach((website) => {
        const option = document.createElement('option');
        option.value = website;
        option.textContent = website;
        websiteFilter.appendChild(option);
      });
  } catch (error) {
    logger.error('Error updating website filter options:', error);
  }
}

function updateScriptsList(scripts, elements) {
  if (!elements.scriptsList) return;

  elements.scriptsList.innerHTML = '';

  // empty state
  if (scripts.length === 0) {
    if (elements.emptyState) elements.emptyState.style.display = 'block';
    updateScriptCount(0);
    return;
  }

  if (elements.emptyState) elements.emptyState.style.display = 'none';

  const fragment = document.createDocumentFragment();
  scripts.forEach((script) => {
    fragment.appendChild(createScriptListItem(script));
  });

  elements.scriptsList.appendChild(fragment);
  updateScriptCount(scripts.length);
}

function updateScriptCount(count) {
  const scriptCountElement = document.getElementById('scriptCount');
  if (scriptCountElement) {
    scriptCountElement.textContent = count;
  }
}

function createScriptListItem(script) {
  const item = document.createElement('div');
  item.className = 'script-list-item';
  item.dataset.scriptId = script.id;

  // Toggle switch column
  const toggleSwitch = document.createElement('label');
  toggleSwitch.className = 'toggle-switch';

  const toggleInput = document.createElement('input');
  toggleInput.type = 'checkbox';
  toggleInput.checked = script.enabled;
  toggleInput.addEventListener('change', () => toggleScript(script.id, toggleInput.checked));

  const toggleSlider = document.createElement('span');
  toggleSlider.className = 'toggle-slider';

  toggleSwitch.append(toggleInput, toggleSlider);

  // Name & Description column
  const nameCol = document.createElement('div');
  nameCol.className = 'script-name-col';

  if (script.icon && /^(https?:|data:image\/)/i.test(script.icon)) {
    const icon = document.createElement('img');
    icon.src = script.icon;
    icon.className = 'script-icon';
    nameCol.appendChild(icon);
  }

  const nameAndDesc = document.createElement('div');
  const name = document.createElement('h3');
  name.className = 'script-name';
  name.textContent = script.name;

  const description = document.createElement('p');
  description.className = 'script-description';
  description.textContent = script.description || 'No description provided.';

  nameAndDesc.append(name, description);
  nameCol.append(nameAndDesc);

  // Version column
  const versionCol = document.createElement('div');
  versionCol.className = 'script-version-col';
  versionCol.textContent = script.version || '1.0.0';

  if (script.updateInfo?.pendingVersion) {
    const pending = document.createElement('span');
    pending.className = 'update-pending-badge';
    pending.textContent = `→ v${script.updateInfo.pendingVersion}`;
    pending.title = 'An update is waiting for your review.';
    versionCol.appendChild(pending);
  }

  // Sites column
  const sitesCol = document.createElement('div');
  sitesCol.className = 'script-sites-col';
  const targetUrls = script.targetUrls || [];
  if (targetUrls.length > 0) {
    if (targetUrls.length === 1) {
      sitesCol.textContent = formatUrlPattern(targetUrls[0]);
    } else {
      sitesCol.textContent = formatUrlPattern(targetUrls[0]);
      const span = document.createElement('span');
      span.className = 'site-count';
      span.textContent = `+${targetUrls.length - 1}`;
      const formattedUrls = targetUrls.map(formatUrlPattern);
      span.title = formattedUrls.join('\n');
      span.setAttribute('aria-label', `Additional sites: ${formattedUrls.join(', ')}`);
      sitesCol.appendChild(span);
    }
  } else {
    sitesCol.textContent = 'All sites';
  }

  // Run At column
  const runAtCol = document.createElement('div');
  runAtCol.className = 'script-runat-col';
  runAtCol.textContent = formatRunAt(script.runAt);

  // Actions column
  const actions = document.createElement('div');
  actions.className = 'script-actions';

  const editButton = document.createElement('button');
  editButton.className = 'btn-action btn-edit';
  const editIcon = createIcon('edit-2');
  editButton.appendChild(editIcon);
  editButton.title = 'Edit Script';
  editButton.addEventListener('click', () => editScript(script.id));
  actions.appendChild(editButton);

  if (script.updateInfo?.pendingVersion) {
    const reviewButton = document.createElement('button');
    reviewButton.className = 'btn-action btn-review';
    const reviewIcon = createIcon('refresh-cw');
    reviewButton.appendChild(reviewIcon);
    reviewButton.title = 'Review pending update';
    reviewButton.addEventListener('click', () => reviewUpdate(script.id));
    actions.appendChild(reviewButton);
  }

  if (usesStoredValues(script)) {
    const clearDataButton = document.createElement('button');
    clearDataButton.className = 'btn-action btn-clear-data';
    clearDataButton.appendChild(createIcon('database'));
    clearDataButton.title = 'Clear stored data';
    clearDataButton.addEventListener('click', () => clearScriptData(script.id));
    actions.appendChild(clearDataButton);
  }

  const deleteButton = document.createElement('button');
  deleteButton.className = 'btn-action btn-delete';
  const deleteIcon = createIcon('trash-2');
  deleteButton.appendChild(deleteIcon);
  deleteButton.title = 'Delete Script';
  deleteButton.addEventListener('click', () => deleteScript(script.id));
  actions.appendChild(deleteButton);

  item.append(toggleSwitch, nameCol, versionCol, sitesCol, runAtCol, actions);

  return item;
}

const STORAGE_API_FLAGS = [
  'gmSetValue',
  'gmGetValue',
  'gmDeleteValue',
  'gmListValues',
  'gmAddValueChangeListener',
];

function usesStoredValues(script) {
  return STORAGE_API_FLAGS.some((flag) => script?.[flag] === true);
}

const REASON_LABELS = {
  modified: 'Locally modified since install.',
  permissions: 'The update adds new permissions.',
};

const DIFF_PAGE_ROWS = 2000;
const DIFF_MARKS = { added: '+', removed: '-', same: ' ' };

// Zero-width and text-direction characters can make code read differently from
// what it does, so a review shows them as codes.
function revealHiddenCharacters(text) {
  return text.replace(
    /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g,
    (char) => `⟨U+${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`
  );
}

function createDiffRow(row) {
  const line = document.createElement('div');
  line.className = `diff-row diff-${row.type}`;
  if (row.type === 'skipped') {
    line.textContent = `${row.count} unchanged line${row.count === 1 ? '' : 's'}`;
    return line;
  }
  for (const number of [row.oldLine, row.newLine]) {
    const cell = document.createElement('span');
    cell.className = 'diff-number';
    cell.textContent = number ?? '';
    line.appendChild(cell);
  }
  const text = document.createElement('span');
  text.className = 'diff-text';
  text.textContent = `${DIFF_MARKS[row.type]} ${revealHiddenCharacters(row.text)}`;
  line.appendChild(text);
  return line;
}

function createDiffView(oldCode, newCode) {
  const rows = diffLines(oldCode, newCode);
  const count = (type) => rows.filter((row) => row.type === type).length;

  const view = document.createElement('div');
  const summary = document.createElement('p');
  summary.className = 'diff-summary';
  summary.textContent = `Code changes: ${count('added')} added, ${count('removed')} removed`;

  const body = document.createElement('div');
  body.className = 'diff-body';
  body.tabIndex = 0;
  body.setAttribute('role', 'region');
  body.setAttribute('aria-label', 'Code changes');

  const visible = collapseUnchanged(rows);
  let shown = 0;
  const showMore = () => {
    const page = visible.slice(shown, shown + DIFF_PAGE_ROWS);
    body.append(...page.map(createDiffRow));
    shown += page.length;
    if (shown >= visible.length) return;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn-secondary diff-more';
    more.textContent = `Show more (${visible.length - shown} lines left)`;
    more.addEventListener('click', () => {
      more.remove();
      showMore();
    });
    body.appendChild(more);
  };
  showMore();
  view.append(summary, body);
  return view;
}

// `loadPreview` resolves to the update's code and details. Applying is only
// possible once they're on screen.
async function openUpdateReviewModal(script, loadPreview) {
  document.getElementById('updateReviewModal')?.remove();

  const modal = document.createElement('dialog');
  modal.className = 'update-review-dialog';
  modal.id = 'updateReviewModal';
  modal.setAttribute('aria-labelledby', 'updateReviewTitle');
  modal.setAttribute('closedby', 'any');
  modal.addEventListener('close', () => modal.remove());

  const header = document.createElement('div');
  header.className = 'update-review-header';
  const title = document.createElement('h2');
  title.id = 'updateReviewTitle';
  title.textContent = `Update review: ${script.name || 'Untitled Script'}`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'update-review-close';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => modal.close());
  header.append(title, closeBtn);

  const content = document.createElement('div');
  content.className = 'update-review-content';

  const reason = document.createElement('p');
  reason.className = 'update-review-reason';
  content.appendChild(reason);

  const list = document.createElement('dl');
  list.className = 'update-review-list';
  content.appendChild(list);

  const showDetails = ({ pendingVersion, pendingReason, pendingChanges: changes = {} }) => {
    reason.textContent =
      REASON_LABELS[pendingReason] || 'The update needs confirmation before it can be applied.';
    const describe = (items) => (items?.length ? items.join(', ') : 'none');
    const rows = [
      ['Version', `${script.version || '1.0.0'} → ${pendingVersion}`],
      ['Added grants', describe(changes.grants)],
      ['Added URL matches', describe(changes.matches)],
      ['Expanded @connect', describe(changes.connect)],
    ];
    list.replaceChildren(
      ...rows.flatMap(([label, value]) => {
        const dt = document.createElement('dt');
        dt.textContent = label;
        const dd = document.createElement('dd');
        dd.textContent = value;
        return [dt, dd];
      })
    );
  };
  showDetails(script.updateInfo || {});

  const diff = document.createElement('div');
  diff.className = 'update-review-diff';
  diff.setAttribute('aria-live', 'polite');
  diff.textContent = 'Loading code changes…';
  content.appendChild(diff);

  const note = document.createElement('p');
  note.className = 'update-review-note';
  note.textContent =
    'Approved updates are stored as a snapshot in version history before they overwrite your script.';
  content.appendChild(note);

  const formActions = document.createElement('div');
  formActions.className = 'update-review-actions';
  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'btn-primary';
  applyBtn.textContent = 'Apply update';
  applyBtn.disabled = true;
  const rejectBtn = document.createElement('button');
  rejectBtn.type = 'button';
  rejectBtn.className = 'btn-secondary';
  rejectBtn.textContent = 'Discard update';
  let codeHash;
  const decide = async (approve) => {
    applyBtn.disabled = true;
    rejectBtn.disabled = true;
    try {
      await decideScriptUpdate(script.id, approve, codeHash);
    } catch {
      // decideScriptUpdate already reported the failure in a toast.
    } finally {
      modal.close();
    }
  };
  applyBtn.addEventListener('click', () => decide(true));
  rejectBtn.addEventListener('click', () => decide(false));
  formActions.append(applyBtn, rejectBtn);
  content.appendChild(formActions);

  modal.append(header, content);
  document.body.appendChild(modal);
  modal.showModal();

  try {
    const preview = await loadPreview();
    showDetails(preview);
    diff.replaceChildren(createDiffView(preview.currentCode, preview.newCode));
    codeHash = preview.codeHash;
    applyBtn.disabled = false;
  } catch (error) {
    logger.warn('Failed to load update preview:', error);
    diff.textContent = `Couldn't load the code changes: ${error.message}`;
  }
}

function showNotification(message, type = 'info') {
  let notificationContainer = document.querySelector('.notification-container');
  if (!notificationContainer) {
    notificationContainer = document.createElement('div');
    notificationContainer.className = 'notification-container';
    document.body.appendChild(notificationContainer);
  }

  const notification = document.createElement('div');
  notification.className = `notification notification-${type}`;
  const iconName =
    type === 'success'
      ? 'check-circle'
      : type === 'error'
        ? 'x-circle'
        : type === 'warning'
          ? 'alert-triangle'
          : 'info';
  const icon = createIcon(iconName);

  const content = document.createElement('div');
  content.className = 'notification-content';
  content.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.className = 'notification-close';
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => {
    notification.classList.add('notification-hide');
    setTimeout(() => notification.remove(), 300);
  });

  notification.append(icon, content, closeBtn);
  notificationContainer.appendChild(notification);

  // remove
  setTimeout(() => {
    if (notification.parentElement) {
      notification.classList.add('notification-hide');
      setTimeout(() => notification.remove(), 300);
    }
  }, 5000);
}

window.updateWebsiteFilterOptions = updateWebsiteFilterOptions;
window.updateScriptsList = updateScriptsList;
window.showNotification = showNotification;

export {
  setupTabs,
  updateWebsiteFilterOptions,
  updateScriptsList,
  showNotification,
  openUpdateReviewModal,
};
