// The Cloudflare Access plugin's contract for server code (`@earendil-works/pi-roam/v1/server/cloudflare-access`).
// Cloudflare Access adds headers to forwarded requests; this plugin reads them and maps identities to Pi Roam persons.

import type { HttpRequest } from "@earendil-works/pi-roam/v1/server";
import type { RelayedIdentity, RelayedIdentitySource, SignInProvider } from "@earendil-works/pi-roam/v1/server/sign-in";
import { CLOUDFLARE_RELAY, CLOUDFLARE_SIGN_IN_PROVIDER } from "./plugin.ts";

/**
 * The header Cloudflare Access names the authenticated user's email in. The only identity header it documents besides
 * the JWT, and unsigned: the relay admits a request only when it matches the JWT's email.
 */
export const CF_EMAIL_HEADER = "cf-access-authenticated-user-email";

/**
 * The sign-in provider for Cloudflare Access users. Its routes are served under
 * `/_pi-roam/sign-in/cloudflare/`.
 */
export const CloudflareSignIn: SignInProvider = {
	name: CLOUDFLARE_SIGN_IN_PROVIDER,
	title: { namespace: "colin.cloudflare-access", key: "cloudflareSignIn", params: [] },
	routes: {},
};

/**
 * Who stands behind `request`: the user its email header names, on a request this plugin's relay verified (its JWT
 * is valid and issued to that email); no one on any other.
 */
export function cloudflareIdentityOf(request: HttpRequest): RelayedIdentity | undefined {
	// Only respond to requests that Cloudflare verified (provenance kind "relayed")
	if (request.provenance.kind !== "relayed" || request.provenance.relay !== CLOUDFLARE_RELAY) {
		return undefined;
	}

	const email = request.headers.get(CF_EMAIL_HEADER);
	if (email === null) {
		return undefined;
	}

	// Use the email as the subject (stable identifier from Cloudflare)
	const subject = email.toLowerCase();

	return {
		kind: "identity",
		provider: CLOUDFLARE_SIGN_IN_PROVIDER,
		subject,
	};
}

/**
 * The relayed identities source for Cloudflare Access.
 * This maps Cloudflare-verified requests to Pi Roam identities.
 */
export function cloudflareRelayedIdentities(): RelayedIdentitySource {
	return {
		relay: CLOUDFLARE_RELAY,
		route: CLOUDFLARE_SIGN_IN_PROVIDER,
		leave: "/_pi-roam/sign-in/cloudflare/",
		identityOf: cloudflareIdentityOf,
		joined: async () => {
			console.log("[Cloudflare Access] Joined");
		},
	};
}
