'use strict';
/* The look the window opens with (D896). The page keeps the owner's pick of light or dark and names its ground in <meta name="theme-color">; the window
   remembers which of the two it was, so the next start (the window itself, and the pages it shows before the server answers) already has it and nothing
   flashes. Until a page has said so it is dark, as the app is without a pick. */
const fs = require('node:fs');
const path = require('node:path');

const NAME = 'look.json';

/* Whether '#rrggbb' is nearer to black than to white; null for anything else (a page that names no colour). */
function isDark(color) {
  const parts = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(color || ''));
  return parts ? parts.slice(1).reduce((sum, part) => sum + Number.parseInt(part, 16), 0) < 384 : null;
}

function readDark(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, NAME), 'utf8')).dark !== false;
  } catch {
    return true;
  }
}

function keepDark(dir, color) {
  const dark = isDark(color);
  if (dark === null || dark === readDark(dir)) return;
  try {
    fs.writeFileSync(path.join(dir, NAME), JSON.stringify({ dark }));
  } catch { /* the next start is dark then, which is no reason to stop anybody's work */ }
}

module.exports = { NAME, isDark, readDark, keepDark };
