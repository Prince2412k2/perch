// Builds the parser that takes bundled site code apart: plain WebAssembly, without generated glue.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const target = process.env.CARGO_TARGET_DIR ?? 'unpack/target';
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '--manifest-path', 'unpack/Cargo.toml'], { stdio: 'inherit' });
mkdirSync('unpack/pkg', { recursive: true });
copyFileSync(join(target, 'wasm32-unknown-unknown/release/anybot_unpack.wasm'), 'unpack/pkg/unpack.wasm');
