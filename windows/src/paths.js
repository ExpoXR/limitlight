// Where LimitLight keeps its files. LIMITLIGHT_USER_DATA lets tests (and portable runs) point
// every store at a temporary folder without loading Electron.
const userData = () => process.env.LIMITLIGHT_USER_DATA || require('electron').app.getPath('userData');

module.exports = { userData };
