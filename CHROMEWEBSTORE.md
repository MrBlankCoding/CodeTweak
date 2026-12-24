# Chrome Web Store Listing — CodeTweak

> Last Updated: 2026-12-23

## Store Listing

**Extension Name** [REQUIRED]
CodeTweak

**Short Description** [REQUIRED]
Userscript manager with a built-in code editor. Write, install, and safely update scripts that customize any website.

_Comes from `appDescription` in `src/_locales`, so it changes when a new package is uploaded._

**Detailed Description** [REQUIRED]

```text
Change how any website looks and works with small scripts you write yourself or install from Greasy Fork.

CodeTweak is a free userscript manager with a full code editor built in. Hide what distracts you, automate repetitive clicks, restyle pages, or add features a site is missing.

WRITE SCRIPTS IN YOUR BROWSER
- Code editor with syntax highlighting, autocomplete, error checking, and a minimap
- Simple form fields for a script's sites, timing, and permissions, so you don't have to memorize the syntax
- Right-click any element on a page to hide it, remove it, click it, or watch it, and CodeTweak writes the script for you
- Version history that lets you restore earlier saves

INSTALL SCRIPTS OTHERS HAVE MADE
- Click Install on Greasy Fork and review the code before you save it
- Drag userscript files onto the dashboard to import several at once
- Supports widely used GM APIs, including storage, cross-site requests, notifications, menu commands, clipboard, and downloads

UPDATES YOU CONTROL
- Scripts are checked for updates daily, or whenever you click "Check for updates"
- Updates that ask for new permissions, or would overwrite your own edits, wait for your approval
- Before you approve one, see exactly which lines of code changed

STAY ORGANIZED
- Search and filter your scripts by site, status, or run timing
- Switch any script on or off from the toolbar popup
- Export all your scripts as files whenever you want a backup
- Available in English, Spanish, and French

GETTING STARTED
1. Install CodeTweak, then open its details page in chrome://extensions and turn on "Allow User Scripts". On older versions of Chrome, turn on Developer mode instead.
2. Click the CodeTweak icon in your toolbar.
3. Create a new script, or install one from greasyfork.org.
4. Reload the page you want to change.

PRIVATE BY DESIGN
No accounts, ads, analytics, or tracking. Your scripts and settings are stored in your browser and are never sent to us. CodeTweak goes online only to install and update scripts, download the libraries they list, and make requests your scripts ask for.

Userscripts can read and change the pages they run on, so only install scripts from authors you trust.

HELP AND FEEDBACK
Guide: https://mrblankcoding.github.io/CodeTweak/
Report a problem or suggest a feature: https://github.com/MrBlankCoding/CodeTweak/issues
```

**Category** [REQUIRED]
Developer Tools

**Single Purpose** [REQUIRED]
Manage userscripts: write, install, update, and run user-provided scripts that customize the web pages the user chooses.

**Primary Language** [REQUIRED]
English

---

## Graphics & Assets

| Asset                      | Dimensions   | Status   | Filename                            |
| -------------------------- | ------------ | -------- | ----------------------------------- |
| Store Icon [REQUIRED]      | 128×128 PNG  | ✅ Ready | `src/assets/icons/icon128.png`      |
| Small Icon                 | 16×16 PNG    | ✅ Ready | `src/assets/icons/icon16.png`       |
| Medium Icon                | 48×48 PNG    | ✅ Ready | `src/assets/icons/icon48.png`       |
| Large Icon                 | 512×512 PNG  | ✅ Ready | `src/assets/icons/icon512.png`      |
| Promo Tile                 | 1280×640 PNG | ✅ Ready | `src/assets/icons/icon1280x640.png` |
| Screenshot 1 [REQUIRED]    | 1280×800 PNG | ✅ Ready | `screenshots/06-dashboard.png`      |
| Screenshot 2 [RECOMMENDED] | 1280×800 PNG | ✅ Ready | `screenshots/02-editor-code.png`    |
| Screenshot 3 [RECOMMENDED] | 1280×800 PNG | ✅ Ready | `screenshots/08-editor.png`         |
| Screenshot 4               | 1280×800 PNG | ✅ Ready | `screenshots/07-update-review.png`  |

### Screenshot Notes

Keep video downloaders, link bypassers, and similar scripts out of store screenshots: they invite policy questions in review.

- Screenshot 1: Dashboard overview displaying installed scripts, search, and status toggles.
- Screenshot 2: In-browser code editor with syntax highlighting and action toolbar.
- Screenshot 3: Editor with the Script Information panel open beside the code.
- Screenshot 4: Update review showing new permissions and the code changes line by line.

---

## Permissions Justification

| Permission                  | Type             | Justification                                                                                                                                                                                   |
| --------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                   | permissions      | Stores user scripts, editor settings, and dependency cache locally on device.                                                                                                                   |
| `unlimitedStorage`          | permissions      | Prevents quota errors when storing large user scripts, snapshots, and third-party libraries.                                                                                                    |
| `tabs`                      | permissions      | Reads the active tab URL to display matching user scripts and script count badges in the toolbar icon.                                                                                          |
| `scripting`                 | permissions      | Injects the visual element selector overlay on web pages when initiated from the context menu.                                                                                                  |
| `contextMenus`              | permissions      | Adds a "Select Element for Script" right-click menu item to assist users in selecting page elements.                                                                                            |
| `notifications`             | permissions      | Enables user scripts to display desktop notifications for user alerts.                                                                                                                          |
| `offscreen`                 | permissions      | Hosts an offscreen document to handle background clipboard writing without interrupting active pages.                                                                                           |
| `clipboardWrite`            | permissions      | Allows user scripts to copy text to the system clipboard upon user command.                                                                                                                     |
| `downloads`                 | permissions      | Allows user scripts to save exported files and download resources directly.                                                                                                                     |
| `userScripts`               | permissions      | Registers and executes user-provided scripts in the browser user script environment.                                                                                                            |
| `alarms`                    | permissions      | Runs periodic background checks to detect and apply updates to installed scripts.                                                                                                               |
| `http://*/*`, `https://*/*` | host_permissions | Runs user scripts on the sites each script targets, which can be any website the user chooses, checks scripts' update addresses, and makes the cross-site requests a script is allowed to make. |

---

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

All scripts, settings, cache, and history remain strictly on the user's local machine using local browser storage. No analytics, tracking, or user information is collected or transmitted off-device.

### Data Use Certification

- [x] Data is NOT sold to third parties
- [x] Data is NOT used or transferred for purposes unrelated to the extension's core functionality
- [x] Data is NOT used or transferred to determine creditworthiness or for lending purposes

---

## Version History

| Version | Date       | Changes                                                                                                                                               |
| ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.2.0   | 2026-12-23 | "Check for updates" button, code diff when reviewing script updates, stricter URL matching, better GM API compatibility, and fixes to script updates. |
| 4.1.0   | 2026-11-21 | Sandbox deobfuscator evaluation under MV3 CSP, background async message handling refactor, persistent badge color state, and CWS publishing metadata. |
