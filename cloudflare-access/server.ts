// The Cloudflare Access plugin on the server: contributes the sign-in provider that signs in whom Cloudflare Access
// authenticated (`sign-in.ts`), signs them out of Access too (`sign-out.ts`), and serves its configuration.
//
// The JWT verifier is loaded at plugin startup from the configuration document and refreshed periodically.
// If the verifier isn't loaded (no config, fetch failed), the provider refuses everyone.

import { type Context, contribute, defineFacet, sleep, withCancel } from "@earendil-works/pi-roam/v1";
import { Http, PageHeadScripts, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import { EndedSessions } from "./access.ts";
import { CloudflareAccessConfig } from "./contract.ts";
import { createCloudflareJwtVerifier, type JwtVerifier } from "./jwt.ts";
import { cloudflareAccessPlugin } from "./plugin.ts";
import { cloudflareSignIn, SIGN_IN_PAGE_CSP } from "./sign-in.ts";
import { signOutWraps } from "./sign-out.ts";
import { signedOutScript } from "./signed-out.ts";
import { CloudflareConfigStore, serveConfigStore } from "./store.ts";

/** How often to refresh the JWT verifier (1 hour). Cloudflare rotates keys periodically. */
const REFRESH_INTERVAL_MS = 60 * 60 * 1000;

/** The JWT verifier, loaded at plugin startup. Undefined if not yet loaded or config missing. */
let jwtVerifier: JwtVerifier | undefined;

/** The Access sessions signed out of here. */
const endedSessions = new EndedSessions();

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

	// Contribute the sign-in provider, the script that takes signed-out pages to it, and the sign-out
	contribute(host, cloudflareAccessPlugin.id("sign-in"), (self) => {
		self.contribute(
			SignInProviders,
			cloudflareSignIn(() => jwtVerifier, endedSessions),
		);
		self.contribute(Http, { csp: SIGN_IN_PAGE_CSP, wraps: signOutWraps(() => jwtVerifier, endedSessions) });
		self.contribute(PageHeadScripts, signedOutScript);
	});
});
