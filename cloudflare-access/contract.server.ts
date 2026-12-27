// The Cloudflare Access plugin's contract for server code (`@earendil-works/pi-roam/v1/server/cloudflare-access`).
// Cloudflare Access adds headers to forwarded requests; this plugin reads them and maps identities to Pi Roam persons.

import type { HttpRequest } from "@earendil-works/pi-roam/v1/server";
import type { RelayedIdentity, RelayedIdentitySource, SignInProvider } from "@earendil-works/pi-roam/v1/server/sign-in";
import { CLOUDFLARE_RELAY, CLOUDFLARE_SIGN_IN_PROVIDER } from "./plugin.ts";

/**
 * The Cloudflare Access headers Cloudflare adds to authenticated requests:
 * - `Cf-Access-Authenticated-User-Email`: the user's email address
 * - `Cf-Access-Authenticated-User-Uuid`: the user's UUID
 * - `Cf-Access-Authenticated-User-Uuid`: a unique identifier for the user
 */
export const CF_EMAIL_HEADER = "cf-access-authenticated-user-email";
export const CF_UUID_HEADER = "cf-access-authenticated-user-uuid";
export const CF_IDENTITY_HEADER = "cf-access-authenticated-user-identity";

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
 * The Cloudflare Access relay: verifies requests that carry Cloudflare's authentication headers.
 * Cloudflare Access adds these headers only after authenticating the user, so their presence
 * indicates a verified request.
 *
 * Security note: This relies on Cloudflare Access stripping any client-supplied headers with
 * these names before adding its own. This is Cloudflare's documented behavior.
 */
export function cloudflareIdentityOf(request: HttpRequest): RelayedIdentity | undefined {
	// Only respond to requests that Cloudflare verified (provenance kind "relayed")
	if (request.provenance.kind !== "relayed" || request.provenance.relay !== CLOUDFLARE_RELAY) {
		return undefined;
	}

	const email = request.headers.get(CF_EMAIL_HEADER);
	const uuid = request.headers.get(CF_UUID_HEADER);

	if (email === null || uuid === null) {
		return undefined;
	}

	// Use the email as the subject (stable identifier from Cloudflare)
	// The UUID can be used as an alternative if email is not available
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
			// No special handling needed for Cloudflare Access
		},
	};
}
