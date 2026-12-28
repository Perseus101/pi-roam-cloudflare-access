// The script every signed-out page runs in its head: it takes a visitor who came through Cloudflare Access to the
// sign-in route, which signs them in and brings them back to the page they opened.

import type { PageHeadScript } from "@earendil-works/pi-roam/v1/server";
import { SIGN_IN_ROUTE } from "./plugin.ts";

export const signedOutScript: PageHeadScript = {
	when: "signedOut",
	source: `(() => {
	if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) return;
	const signIn = ${JSON.stringify(SIGN_IN_ROUTE)};
	const route = encodeURIComponent(location.pathname + location.search);
	fetch(signIn).then(
		(answer) => {
			if (answer.ok && !answer.redirected) location.replace(signIn + "#route=" + route);
		},
		() => {},
	);
})();`,
};
