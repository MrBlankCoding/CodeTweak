import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  setupTabs,
  updateWebsiteFilterOptions,
  updateScriptsList,
  showNotification,
  openUpdateReviewModal,
} from '../../src/dashboard/dashboard-ui.js';

describe('dashboard-ui', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('switches tabs and marks the active one', () => {
    document.body.innerHTML = `
      <button class="nav-item" data-tab="scripts"></button>
      <button class="nav-item" data-tab="settings"></button>
      <div id="scripts-tab" class="tab-content"></div>
      <div id="settings-tab" class="tab-content"></div>`;
    const navItems = [...document.querySelectorAll('.nav-item')];
    const tabContents = [...document.querySelectorAll('.tab-content')];
    setupTabs(navItems, tabContents);

    navItems[1].click();
    expect(navItems[1].classList.contains('active')).toBe(true);
    expect(navItems[0].classList.contains('active')).toBe(false);
    expect(document.getElementById('settings-tab').classList.contains('active')).toBe(true);
  });

  it('ignores missing nav items', () => {
    expect(() => setupTabs(null, [])).not.toThrow();
    expect(() => setupTabs([], null)).not.toThrow();
  });

  it('builds sorted website filter options from targetUrls', () => {
    const select = document.createElement('select');
    updateWebsiteFilterOptions(
      [
        { targetUrls: ['https://b.example.com/*', 'https://a.example.com/*'] },
        { targetUrls: ['not-a-url'] },
        {},
      ],
      select
    );
    const values = [...select.options].map((o) => o.value);
    expect(values[0]).toBe('');
    expect(values).toContain('b.example.com');
    expect(values).toContain('a.example.com');
    expect(values).toContain('not-a-url');
    const hosts = values.slice(1);
    expect([...hosts].sort()).toEqual(hosts);
  });

  it('renders scripts and toggles empty state', () => {
    document.body.innerHTML = `<span id="scriptCount"></span>
      <div id="scriptsList"></div><div id="emptyState"></div>`;
    global.toggleScript = vi.fn();
    global.editScript = vi.fn();
    global.deleteScript = vi.fn();
    const elements = {
      scriptsList: document.getElementById('scriptsList'),
      emptyState: document.getElementById('emptyState'),
    };
    updateScriptsList(
      [{ id: 's1', name: 'A', enabled: true, targetUrls: ['https://a.com/*'] }],
      elements
    );
    expect(elements.scriptsList.children).toHaveLength(1);
    expect(elements.emptyState.style.display).toBe('none');
    expect(document.getElementById('scriptCount').textContent).toBe('1');

    updateScriptsList([], elements);
    expect(elements.emptyState.style.display).toBe('block');
  });

  it('offers to clear stored data only for scripts that use storage', () => {
    document.body.innerHTML = '<div id="scriptCount"></div><div id="scriptsList"></div>';
    global.toggleScript = vi.fn();
    global.editScript = vi.fn();
    global.deleteScript = vi.fn();
    global.clearScriptData = vi.fn();
    const elements = { scriptsList: document.getElementById('scriptsList'), emptyState: null };

    updateScriptsList(
      [
        { id: 'plain', name: 'Plain', enabled: true, targetUrls: [] },
        { id: 'stores', name: 'Stores', enabled: true, targetUrls: [], gmGetValue: true },
      ],
      elements
    );

    const buttons = elements.scriptsList.querySelectorAll('.btn-clear-data');
    expect(buttons).toHaveLength(1);
    buttons[0].click();
    expect(global.clearScriptData).toHaveBeenCalledWith('stores');
  });

  it('shows site details on the site-count hover without a features column', () => {
    document.body.innerHTML = '<div id="scriptCount"></div><div id="scriptsList"></div>';
    global.toggleScript = vi.fn();
    global.editScript = vi.fn();
    global.deleteScript = vi.fn();

    const elements = {
      scriptsList: document.getElementById('scriptsList'),
      emptyState: null,
    };
    updateScriptsList(
      [
        {
          id: 'multi-site',
          name: 'Multi-site',
          enabled: true,
          targetUrls: ['https://example.com/*', 'https://other.example/path'],
        },
      ],
      elements
    );

    const item = elements.scriptsList.firstElementChild;
    const siteCount = item.querySelector('.site-count');
    expect(siteCount.textContent).toBe('+1');
    expect(siteCount.title).toBe('example.com\nother.example/path');
    expect(siteCount.getAttribute('aria-label')).toBe(
      'Additional sites: example.com, other.example/path'
    );
    expect(item.querySelector('.script-features-col')).toBeNull();
    expect(item.children).toHaveLength(6);
  });

  it('shows and auto-dismisses notifications', () => {
    vi.useFakeTimers();
    try {
      showNotification('hello', 'success');
      const note = document.querySelector('.notification-success');
      expect(note).toBeTruthy();
      expect(note.textContent).toContain('hello');
      note.querySelector('.notification-close').click();
      vi.advanceTimersByTime(600);
      expect(document.querySelector('.notification-success')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('update review dialog', () => {
    beforeEach(() => {
      // jsdom has no modal dialog support.
      HTMLDialogElement.prototype.showModal = vi.fn(function () {
        this.open = true;
      });
      HTMLDialogElement.prototype.close = vi.fn(function () {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      });
    });

    const pending = { id: 's1', name: 'A', version: '1.0', updateInfo: { pendingVersion: '1.1' } };
    const preview = {
      pendingVersion: '1.1',
      currentCode: 'one\ntwo',
      newCode: 'one\n<b>\u202E2</b>',
      codeHash: 'h1',
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('opens as a modal and applies the update', async () => {
      global.decideScriptUpdate = vi.fn(async () => {});
      await openUpdateReviewModal(pending, async () => preview);
      const dialog = document.getElementById('updateReviewModal');
      expect(dialog.showModal).toHaveBeenCalledOnce();
      expect(dialog.textContent).toContain('1.0 → 1.1');

      dialog.querySelector('.btn-primary').click();
      await settle();
      expect(global.decideScriptUpdate).toHaveBeenCalledWith('s1', true, 'h1');
      expect(document.getElementById('updateReviewModal')).toBeNull();
    });

    it('shows the code diff as text, revealing hidden characters', async () => {
      await openUpdateReviewModal(pending, async () => preview);
      const text = (selector) => document.querySelector(`${selector} .diff-text`).textContent;
      expect(text('.diff-removed')).toBe('- two');
      expect(text('.diff-added')).toBe('+ <b>⟨U+202E⟩2</b>');
    });

    it('only allows applying once the code has been shown', async () => {
      let fail;
      const opened = openUpdateReviewModal(
        pending,
        () => new Promise((_, reject) => (fail = reject))
      );
      const apply = document.querySelector('#updateReviewModal .btn-primary');
      expect(apply.disabled).toBe(true);
      fail(new Error('offline'));
      await opened;
      expect(apply.disabled).toBe(true);
      expect(document.querySelector('.update-review-diff').textContent).toMatch(/offline/);
      expect(document.querySelector('#updateReviewModal .btn-secondary').disabled).toBe(false);
    });

    it('closes when the action fails so the error toast is visible', async () => {
      global.decideScriptUpdate = vi.fn(async () => {
        throw new Error('offline');
      });
      await openUpdateReviewModal(pending, async () => preview);
      document.querySelector('#updateReviewModal .btn-secondary').click();
      await settle();
      expect(global.decideScriptUpdate).toHaveBeenCalledWith('s1', false, 'h1');
      expect(document.getElementById('updateReviewModal')).toBeNull();
    });
  });
});
