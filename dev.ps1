# Runs the desktop app with Rust build output kept off Google Drive (much faster, no sync locks).
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA "markdown-flow-target"
npm run tauri dev
