// Loaded with `electron -r`: notifications are kept for the test to read and click, and never reach the Mac.
const { Notification } = require('electron');

globalThis.shownNotifications = [];
Notification.prototype.show = function () {
  globalThis.shownNotifications.push(this);
};
