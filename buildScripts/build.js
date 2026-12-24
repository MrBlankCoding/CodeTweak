import { build, transform } from 'esbuild';
import { rmSync, mkdirSync, readdirSync, readFileSync, writeFileSync, createWriteStream } from 'fs';
import { dirname, extname, join, relative } from 'path';
import process from 'process';
import archiver from 'archiver';
import { toFirefoxManifest } from './firefoxManifest.js';

const ALL_TARGETS = ['chrome', 'firefox'];
const args = process.argv.slice(2);
const isProduction = args.includes('--production');
const requested = ALL_TARGETS.filter((target) => args.includes(`--${target}`));
const targets = requested.length > 0 ? requested : ALL_TARGETS;

// Every script the extension loads. Other modules are bundled into these, so
// they aren't shipped on their own.
const ENTRY_POINTS = [
  'src/background/serviceWorker.js',
  'src/content/greasyforkInterceptor.js',
  'src/dashboard/dashboard.js',
  'src/editor/editor.js',
  'src/editor/sandbox.js',
  'src/elementSelector/main.js',
  'src/offscreen/offscreen.js',
  'src/popup/popup.js',
  'src/shared/utils/theme_manager.js',
];

const STATIC_EXTENSIONS = new Set(['.html', '.css', '.png', '.json']);

// Store artwork, and manifests that are written separately.
const NOT_SHIPPED = new Set([
  'src/assets/icons/icon512.png',
  'src/assets/icons/icon1280x640.png',
  'src/manifest.chrome.json',
]);

// Loaded with a plain <script> tag for its JSHINT global, which bundling
// would hide.
const JSHINT_PATH = 'src/assets/scripts/jshint.js';

async function minifyStatic(path, contents) {
  const extension = extname(path);
  if (extension === '.json') return JSON.stringify(JSON.parse(contents));
  if (extension === '.css' || extension === '.js') {
    return (await transform(contents, { loader: extension.slice(1), minify: true })).code;
  }
  return contents;
}

async function copyStaticFiles(outdir, isSkipped) {
  const files = readdirSync('src', { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => STATIC_EXTENSIONS.has(extname(path)) || path === JSHINT_PATH)
    .filter((path) => !NOT_SHIPPED.has(path) && !isSkipped(path));

  for (const path of files) {
    const destination = join(outdir, relative('src', path));
    const contents = readFileSync(path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, isProduction ? await minifyStatic(path, contents) : contents);
  }
}

function loadManifest(target) {
  const chromeManifest = JSON.parse(readFileSync('src/manifest.chrome.json', 'utf8'));
  return target === 'firefox' ? toFirefoxManifest(chromeManifest) : chromeManifest;
}

async function buildTarget(target) {
  console.log(`Building for ${target}...`);
  const outdir = `build/${target}`;
  rmSync(outdir, { recursive: true, force: true });
  mkdirSync(outdir, { recursive: true });

  // Firefox has no offscreen API; its background page has a DOM instead.
  const isSkipped = (path) => target === 'firefox' && path.startsWith('src/offscreen/');
  await copyStaticFiles(outdir, isSkipped);

  const manifest = loadManifest(target);
  writeFileSync(join(outdir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  await build({
    entryPoints: ENTRY_POINTS.filter((path) => !isSkipped(path)),
    outbase: 'src',
    bundle: true,
    // Parts of the background are injected into pages as function source, so
    // don't add `keepNames`: its helper wouldn't exist there.
    minify: isProduction,
    outdir,
    logLevel: 'info',
    platform: 'browser',
    alias: {
      path: 'path-browserify',
      'node:path': 'path-browserify',
      assert: 'assert',
      fs: join(process.cwd(), 'buildScripts/browser_stubs/fs_stub.js'),
      'node:fs/promises': join(process.cwd(), 'buildScripts/browser_stubs/fs_promises_stub.js'),
      'isolated-vm': join(process.cwd(), 'buildScripts/browser_stubs/isolated_vm_stub.js'),
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify(isProduction ? 'production' : 'development'),
      'process.env.BABEL_TYPES_8_BREAKING': 'false',
    },
  });

  const archiveName = `codetweak-${target}.zip`;
  const output = createWriteStream(join('build', archiveName));
  const archive = archiver('zip', { zlib: { level: 9 } });

  const closed = new Promise((resolve, reject) => {
    output.on('close', resolve);
    output.on('error', reject);
  });

  archive.on('error', (err) => {
    throw err;
  });

  archive.pipe(output);
  archive.directory(outdir, false);
  await archive.finalize();
  await closed;
  console.log(`Successfully created ${archiveName} (${archive.pointer()} bytes)`);
}

for (const target of targets) {
  await buildTarget(target);
}
