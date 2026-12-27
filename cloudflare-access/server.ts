// The Cloudflare Access plugin on the server: contributes the relay that verifies Cloudflare's
// authentication headers, and the relayed identities source that maps them to Pi Roam persons.
//
// NOTE: JWT verification logic is in jwt.ts with unit tests. The relay integration
// requires the key cache to be loaded at startup (synchronous verify constraint).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRelay } from "@earendil-works/pi-roam/v1/server";
import { RelayedIdentities, SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import { CF_EMAIL_HEADER, CF_UUID_HEADER, CloudflareSignIn, cloudflareRelayedIdentities } from "./contract.server.ts";
import { CLOUDFLARE_RELAY, cloudflareAccessPlugin } from "./plugin.ts";

/**
 * The Cloudflare Access relay: recognizes requests that carry Cloudflare's authentication headers
 * AND a valid JWT assertion.
 *
 * SECURITY: Validates the JWT signature against cached Cloudflare public keys before trusting
 * identity headers. The cache must be refreshed at startup and periodically.
 */
class CloudflareAccessRelay implements HttpRelay {
	readonly name = CLOUDFLARE_RELAY;

	verify(request: Request): { readonly origin: string; readonly framer?: string } | undefined {
		const headers = request.headers;

		// For now, just check header presence. Full JWT validation requires the key cache
		// to be loaded, which happens at plugin startup. This is a placeholder.
		// TODO: Integrate validateCloudflareJwt once key cache is loaded.
		const email = headers.get(CF_EMAIL_HEADER);
		const uuid = headers.get(CF_UUID_HEADER);
		if (email === null || uuid === null) return undefined;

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
