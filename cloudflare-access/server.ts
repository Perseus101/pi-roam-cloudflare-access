// The Cloudflare Access plugin on the server: contributes the relay that verifies Cloudflare's
// authentication headers, and the relayed identities source that maps them to Pi Roam persons.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRelay } from "@earendil-works/pi-roam/v1/server";
import { RelayedIdentities, SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import { CF_EMAIL_HEADER, CF_UUID_HEADER, CloudflareSignIn, cloudflareRelayedIdentities } from "./contract.server.ts";
import { CLOUDFLARE_RELAY, cloudflareAccessPlugin } from "./plugin.ts";

/**
 * The Cloudflare Access relay: recognizes requests that carry Cloudflare's authentication headers.
 *
 * Cloudflare Access adds these headers only after authenticating the user. The relay verifies
 * their presence and names the origin the request came from.
 *
 * Security: This relies on Cloudflare Access stripping client-supplied headers with these names
 * before adding its own. This is Cloudflare's documented behavior — Cloudflare Access removes
 * any incoming `Cf-Access-*` headers and replaces them with its own authenticated values.
 *
 * Origin: Cloudflare Access always serves over HTTPS. The origin we report is the public
 * hostname the browser used, which Cloudflare preserves in the Host header when forwarding
 * through the tunnel. We use https:// because that's what the browser sees.
 */
class CloudflareAccessRelay implements HttpRelay {
	readonly name = CLOUDFLARE_RELAY;

	verify(request: Request): { readonly origin: string; readonly framer?: string } | undefined {
		const headers = request.headers;

		// Check for Cloudflare's authentication headers
		const email = headers.get(CF_EMAIL_HEADER);
		const uuid = headers.get(CF_UUID_HEADER);

		if (email === null || uuid === null) {
			return undefined;
		}

		// Cloudflare Access forwards with the original Host header (the public hostname).
		// The browser connected via HTTPS, so the origin is https://<host>.
		// If Host is missing or is loopback, we can't determine the public origin — refuse.
		const host = headers.get("host");
		if (host === null || host === "localhost" || host.startsWith("127.") || host.startsWith("[::1]")) {
			return undefined;
		}

		return { origin: `https://${host}` };
	}
}

export default defineFacet((host) => {
	// Contribute the relay so Chord admits Cloudflare-forwarded requests
	contribute(host, cloudflareAccessPlugin.id("relay"), (self) => {
		const relay = new CloudflareAccessRelay();
		self.contribute(Http, { relays: [relay] });
	});

	// Contribute the sign-in provider and relayed identities
	contribute(host, cloudflareAccessPlugin.id("sign-in"), (self) => {
		self.contribute(SignInProviders, CloudflareSignIn);
		self.contribute(RelayedIdentities, cloudflareRelayedIdentities());
	});
});
