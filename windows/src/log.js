const fs = require('fs');
const path = require('path');
const { userData } = require('./paths');
const packaged = () => !process.env.LIMITLIGHT_USER_DATA && require('electron').app.isPackaged;

let file = null;
function path_() {
  if (!file) file = path.join(userData(), 'limitlight.log');
  return file;
}

function log(...a) {
  const line = `${new Date().toISOString()} ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`;
  try {
    const p = path_();
    try {
      if (fs.statSync(p).size > 512 * 1024) fs.renameSync(p, p + '.old');
    } catch {}
    fs.appendFileSync(p, line);
  } catch {}
  if (!packaged()) process.stdout.write(line);
}

module.exports = { log, logPath: path_ };
