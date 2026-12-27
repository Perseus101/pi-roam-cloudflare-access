// The Cloudflare Access plugin on the server: contributes the relay that verifies Cloudflare's
// authentication headers, and the relayed identities source that maps them to Pi Roam persons.
//
// The JWT verifier is loaded at plugin startup from the configuration document.
// If the verifier isn't loaded (no config, fetch failed), all relayed requests are rejected.

import { contribute, defineFacet, obj, str } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRelay } from "@earendil-works/pi-roam/v1/server";
import { RelayedIdentities, SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import { CF_EMAIL_HEADER, CF_UUID_HEADER, CloudflareSignIn, cloudflareRelayedIdentities } from "./contract.server.ts";
import { createCloudflareJwtVerifier, extractJwt, type JwtVerifier } from "./jwt.ts";
import { CLOUDFLARE_RELAY, cloudflareAccessPlugin } from "./plugin.ts";

/** The stored configuration: team domain and audience tag. */
const ConfigDoc = cloudflareAccessPlugin.document("config", {
	schema: obj({ teamDomain: str(), audience: str() }),
	version: 1,
	persist: true,
	checkpointWhen: () => true,
	initial: () => ({ teamDomain: "", audience: "" }),
});

/** The configuration store, served on the host. */
export const CloudflareConfigStore = cloudflareAccessPlugin.local("config-store", {
	version: 1,
	params: {},
	members: {
		teamDomain: str(),
		audience: str(),
	},
});

/** The JWT verifier, loaded at plugin startup. Undefined if not yet loaded or config missing. */
let jwtVerifier: JwtVerifier | undefined;

/**
 * The Cloudflare Access relay: recognizes requests that carry a valid Cloudflare Access JWT
 * and authentication headers.
 *
 * SECURITY: Validates the JWT signature before trusting any identity headers.
 * If the verifier isn't loaded, all requests are rejected.
 */
class CloudflareAccessRelay implements HttpRelay {
	readonly name = CLOUDFLARE_RELAY;

	verify(request: Request): { readonly origin: string; readonly framer?: string } | undefined {
		const headers = request.headers;

		// Extract and validate the JWT
		const token = extractJwt(headers);
		if (token === null || jwtVerifier === undefined) {
			return undefined; // Reject: no token or verifier not loaded
		}

		try {
			jwtVerifier(token); // Throws if invalid
		} catch {
			return undefined; // Reject: invalid JWT
		}

		// JWT is valid — now check identity headers
		const email = headers.get(CF_EMAIL_HEADER);
		const uuid = headers.get(CF_UUID_HEADER);
		if (email === null || uuid === null) return undefined;

		// Use the Host header for the origin (Cloudflare preserves the public hostname)
		const host = headers.get("host");
		if (host === null || host === "localhost" || host.startsWith("127.") || host.startsWith("[::1]")) {
			return undefined;
		}

		return { origin: `https://${host}` };
	}
}

export default defineFacet((host) => {
	// Serve the config store and load the verifier at startup
	host.serve(CloudflareConfigStore, (_params, self) => {
		const doc = self.document(ConfigDoc);

		// Load verifier on live (startup)
		self.onLive(async (_ctx) => {
			const teamDomain = doc.value.teamDomain;
			const audience = doc.value.audience;
			if (teamDomain && audience) {
				try {
					jwtVerifier = await createCloudflareJwtVerifier({ teamDomain, audience });
				} catch (error) {
					console.error("Cloudflare Access: failed to load JWT verifier:", error);
					jwtVerifier = undefined;
				}
			}
		});

		return {
			teamDomain: self.derive([doc], ([{ teamDomain }]) => teamDomain),
			audience: self.derive([doc], ([{ audience }]) => audience),
		};
	});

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
