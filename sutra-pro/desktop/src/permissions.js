'use strict';
/* Which permissions the window grants (D118, D896). The page is the server's own; it gets the two things it needs and nothing else: writing plain text
   to the clipboard, for its Copy buttons (Electron grants nothing unless asked, and a refusal makes `navigator.clipboard.writeText` throw), and
   notices, for "You hear from Sutra when it needs you". Reading the clipboard, the camera, the microphone and the location stay refused, and so does
   everything to a page that is not the server's own. */
const { isInternal } = require('./urls');

const ALLOWED = new Set(['clipboard-sanitized-write', 'notifications']);

/* True when `permission` is one the window grants and `url` (the page that asks) is on the server's own `origin`. */
function permissionAllowed(permission, url, origin) {
  return ALLOWED.has(permission) && isInternal(url, origin);
}

/* The two handlers of the session, shaped as Electron calls them: a request (`callback` takes the answer) and a check (`requestingOrigin`, and the
   address in `details` when the origin is empty). `getOrigin` is asked each time: the server's port is known only once it has started. */
function permissionHandlers(getOrigin) {
  return {
    request(_contents, permission, callback, details) {
      callback(permissionAllowed(permission, details && details.requestingUrl, getOrigin()));
    },
    check(_contents, permission, requestingOrigin, details) {
      return permissionAllowed(permission, requestingOrigin || (details && details.requestingUrl), getOrigin());
    },
  };
}

module.exports = { permissionAllowed, permissionHandlers, ALLOWED };
