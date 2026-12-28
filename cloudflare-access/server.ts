// The Cloudflare Access plugin on the server: contributes the relay that verifies Cloudflare's
// authentication headers, and the relayed identities source that maps them to Pi Roam persons.
//
// The JWT verifier is loaded at plugin startup from the configuration document and refreshed periodically.
// If the verifier isn't loaded (no config, fetch failed), all relayed requests are rejected.

import { type Context, contribute, defineFacet, sleep, withCancel } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRelay, thingServer } from "@earendil-works/pi-roam/v1/server";
import { RelayedIdentities, SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import { CF_EMAIL_HEADER, CloudflareSignIn, cloudflareRelayedIdentities } from "./contract.server.ts";
import { CloudflareAccessConfig } from "./contract.ts";
import { createCloudflareJwtVerifier, extractJwt, type JwtVerifier } from "./jwt.ts";
import { CLOUDFLARE_RELAY, cloudflareAccessPlugin } from "./plugin.ts";
import { CloudflareConfigStore, serveConfigStore } from "./store.ts";

/** How often to refresh the JWT verifier (1 hour). Cloudflare rotates keys periodically. */
const REFRESH_INTERVAL_MS = 60 * 60 * 1000;

/** The JWT verifier, loaded at plugin startup. Undefined if not yet loaded or config missing. */
let jwtVerifier: JwtVerifier | undefined;

/**
 * The public origin the browser is at, from `X-Forwarded-Host`; `undefined` without one that is a plain host name.
 *
 * Pi Roam asks relays only about requests whose `Host` is a loopback name, so the tunnel rewrites `Host`
 * (`httpHostHeader`); cloudflared then sets `X-Forwarded-Host` to the host name the browser asked for, replacing any
 * the client sent.
 */
function publicOrigin(headers: Headers): string | undefined {
	const host = headers.get("x-forwarded-host");
	if (host === null) return undefined;
	const origin = `https://${host.toLowerCase()}`;
	return URL.canParse(origin) && new URL(origin).origin === origin ? origin : undefined;
}

/**
 * The Cloudflare Access relay: recognizes requests that carry a valid Cloudflare Access JWT
 * and authentication headers.
 *
 * SECURITY: Validates the JWT before trusting any identity header, and requires the email header to name the
 * token's own user: the header alone is unsigned, so a valid token must not vouch for someone else's email.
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

		let claims: Record<string, unknown>;
		try {
			claims = jwtVerifier(token); // Throws if invalid
		} catch {
			return undefined; // Reject: invalid JWT
		}

		// JWT is valid — now check the identity header
		const email = headers.get(CF_EMAIL_HEADER);
		if (email === null) return undefined;
		if (typeof claims.email !== "string" || claims.email.toLowerCase() !== email.toLowerCase()) {
			return undefined; // Reject: the header names someone the token was not issued to
		}

		const origin = publicOrigin(headers);
		return origin === undefined ? undefined : { origin };
	}
}

export default defineFacet((host) => {
	serveConfigStore(host);

	// The verifier loader: loads the JWT verifier at startup and refreshes it periodically
	const VerifierLoader = cloudflareAccessPlugin.local("verifier-loader", {
		version: 1,
		params: {},
		members: {},
	});
	host.serve(VerifierLoader, (_params, self) => {
		const store = self.get(CloudflareConfigStore, {});

		const loadVerifier = async () => {
			const teamDomain = store.teamDomain.value;
			const audience = store.audience.value;
			console.log(`[Cloudflare Access] Verifier loader: teamDomain="${teamDomain}", audience="${audience}"`);
			if (teamDomain && audience) {
				try {
					jwtVerifier = await createCloudflareJwtVerifier({ teamDomain, audience });
					console.log(`[Cloudflare Access] JWT verifier created successfully for ${teamDomain}`);
				} catch (error) {
					console.error("Cloudflare Access: failed to load JWT verifier:", error);
					jwtVerifier = undefined;
				}
			} else {
				console.log("[Cloudflare Access] Config values are empty - verifier not created");
			}
		};

		self.onLive(async (ctx) => {
			// Initial load
			await loadVerifier();
			// The schedule: waits for the refresh interval and reloads the verifier
			await schedule(ctx);
		});

		/** The schedule: waits for the refresh interval; reloads the verifier when due. */
		const schedule = async (ctx: Context): Promise<never> => {
			for (;;) {
				const waiting = withCancel(ctx);
				try {
					await sleep(REFRESH_INTERVAL_MS, waiting.context);
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					if (!waiting.context.abortSignal?.aborted) throw error;
					continue;
				}
				// Reload the verifier to pick up rotated keys
				console.log("[Cloudflare Access] Refreshing JWT verifier (periodic refresh)");
				await loadVerifier();
			}
		};

		return {};
	});

	// The verifier loader's schedule runs from the start, not once something asks for it:
	// the reference keeps its object live.
	contribute(host, cloudflareAccessPlugin.id("verifier-run"), (self) => {
		self.get(VerifierLoader, {});
	});

	// Register the thing server for CloudflareAccessConfig
	thingServer(host, CloudflareAccessConfig, {
		implement: ({ self }) => {
			const store = self.get(CloudflareConfigStore, {});
			return {
				teamDomain: () => store.teamDomain,
				audience: () => store.audience,
				set: (input, ctx) => store.set(input, ctx),
			};
		},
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
