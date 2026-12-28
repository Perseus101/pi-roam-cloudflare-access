// The script every signed-out page runs in its head, for a visitor who came through Cloudflare Access. A page just
// opened goes to the sign-in route, which signs them in and brings them back to it. A tab that was signed in until now
// goes to Cloudflare's logout instead.
//
// That tab was signed out, here or in another tab, and must not sign itself in again. Signing out already leaves to the
// logout, but it also ends the page's link, and the page reloads as soon as its reconnect is refused: before a slow
// logout answered, that reload replaces it, and lands here.
//
// It goes only when the route answers this visitor's request (Pi Roam refuses it on one the relay did not verify), so a
// page reached another way stays as it is. Someone with no access stays on the route's page, which says whom to ask.

import { PAGE_SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import type { PageHeadScript } from "@earendil-works/pi-roam/v1/server";
import { ACCESS_LOGOUT, SIGN_IN_ROUTE } from "./plugin.ts";

/** On loopback it doesn't ask: no tunnel is there, and the refusal would only show up in the console. */
export const signedOutScript: PageHeadScript = {
	when: "signedOut",
	source: `(() => {
	if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) return;
	const signIn = ${JSON.stringify(SIGN_IN_ROUTE)};
	const route = encodeURIComponent(location.pathname + location.search);
	// The token this tab's last page was signed in with: read before the page forgets it, and forgotten here, so the
	// tab signs in again once they come back.
	const kept = ${JSON.stringify(PAGE_SIGN_IN_STORAGE)};
	const wasSignedIn = sessionStorage.getItem(kept) !== null;
	sessionStorage.removeItem(kept);
	fetch(signIn).then(
		(answer) => {
			if (!answer.ok || answer.redirected) return;
			location.replace(wasSignedIn ? ${JSON.stringify(ACCESS_LOGOUT)} : signIn + "#route=" + route);
		},
		() => {},
	);
})();`,
};
