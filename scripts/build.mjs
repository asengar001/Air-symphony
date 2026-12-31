import { build } from 'esbuild';
import { cp, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageRoot = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision');
const wasmSource = path.join(packageRoot, 'wasm');
const wasmTarget = path.join(root, 'public', 'wasm');
const modelTargetDir = path.join(root, 'public', 'models');
const modelTarget = path.join(modelTargetDir, 'hand_landmarker.task');
const modelUrl = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

await mkdir(wasmTarget, { recursive: true });
await mkdir(modelTargetDir, { recursive: true });
await cp(wasmSource, wasmTarget, { recursive: true, force: true });

try {
  await access(modelTarget);
} catch {
  console.log('Downloading the MediaPipe hand model…');
  const response = await fetch(modelUrl);
  if (!response.ok) throw new Error(`Could not download hand model: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const { writeFile } = await import('node:fs/promises');
  await writeFile(modelTarget, bytes);
}

await build({
  entryPoints: [path.join(root, 'public', 'src', 'app.js')],
  outfile: path.join(root, 'public', 'src', 'app.bundle.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2020'],
  sourcemap: false,
  logLevel: 'info'
});

console.log('Air Symphony built with locally hosted MediaPipe assets.');
