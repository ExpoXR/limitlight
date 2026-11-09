// Where LimitLight keeps its files. LIMITLIGHT_USER_DATA lets tests (and portable runs) point
// every store at a temporary folder without loading Electron.
const userData = () => process.env.LIMITLIGHT_USER_DATA || require('electron').app.getPath('userData');

// The CLIs' own folders. Claude Code honours CLAUDE_CONFIG_DIR and Codex honours CODEX_HOME; so must
// we (login, usage logs and activity), or their users show as "Not linked".
const os = require('os');
const path = require('path');
const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const codexDir = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

module.exports = { userData, claudeDir, codexDir };
