import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const THREE_LIBS_DIR = path.join(ROOT_DIR, 'node_modules', 'three', 'examples', 'jsm', 'libs');

const DECODER_MAPPINGS = [
  {
    src: path.join(THREE_LIBS_DIR, 'draco', 'gltf'),
    dest: path.join(ROOT_DIR, 'public', 'decoders', 'draco'),
  },
  {
    src: path.join(THREE_LIBS_DIR, 'basis'),
    dest: path.join(ROOT_DIR, 'public', 'decoders', 'basis'),
  },
];

const ALLOWED_EXTENSIONS = new Set(['.js', '.wasm']);

function syncDecoderDirectory(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) {
    return 0;
  }

  fs.mkdirSync(destDir, { recursive: true });
  let copied = 0;

  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (!entry.isFile()) {
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    // Skip README.md and non-runtime files to preserve zero-Markdown repo invariant.
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      continue;
    }
    fs.copyFileSync(path.join(srcDir, entry.name), path.join(destDir, entry.name));
    copied += 1;
  }

  return copied;
}

if (!fs.existsSync(THREE_LIBS_DIR)) {
  console.log('[sync-three-decoders] three package not installed yet; skipping copy.');
  process.exit(0);
}

let totalCopied = 0;
for (const mapping of DECODER_MAPPINGS) {
  totalCopied += syncDecoderDirectory(mapping.src, mapping.dest);
}

console.log(`[sync-three-decoders] Synced ${totalCopied} local decoder binaries into public/decoders/.`);
