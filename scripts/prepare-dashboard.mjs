import { cpSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'dist/sdk/echo-ramp.js');
const targetDir = resolve(root, 'dashboard/public/sdk');
const target = resolve(targetDir, 'echo-ramp.js');

mkdirSync(targetDir, { recursive: true });
cpSync(source, target);
console.log(`Copied SDK → ${target}`);
