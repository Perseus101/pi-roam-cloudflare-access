// JWT verification logic for Cloudflare Access tokens, using the `fast-jwt` library.
//
// Cloudflare Access includes a JWT in the Cf-Access-Jwt-Assertion header.
// The origin MUST validate this JWT's signature before trusting any identity headers.
//
// fast-jwt provides synchronous verification, which fits Pi Roam's synchronous
// HttpRelay.verify() constraint. Keys are fetched asynchronously at startup
// and cached; verification itself is synchronous.
//
// Based on Cloudflare's official example:
// https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/

import { createPublicKey, type JsonWebKey } from "node:crypto";
import { createVerifier } from "fast-jwt";

/** The JWT assertion header Cloudflare Access adds. */
export const CF_JWT_HEADER = "cf-access-jwt-assertion";

/** Configuration for JWT verification. */
export interface JwtVerifierConfig {
	/** Your Cloudflare Access team domain (e.g., https://your-team.cloudflareaccess.com). */
	teamDomain: string;
	/** The Application Audience (AUD) tag for your Access application. */
	audience: string;
}

/** A JWK (JSON Web Key) for an RSA public key. */
interface RsaPublicJwk {
	kty: "RSA";
	n: string;
	e: string;
	kid?: string;
	alg?: string;
	use?: string;
}

/**
 * Converts an RSA public JWK to PEM format.
 * Validates the JWK structure before conversion.
 */
function jwkToPem(jwk: RsaPublicJwk): string {
	if (jwk.kty !== "RSA") {
		throw new Error(`Invalid JWK kty: expected "RSA", got "${jwk.kty}"`);
	}
	if (!jwk.n || !jwk.e) {
		throw new Error("JWK missing required fields: n and e");
	}
	if (jwk.alg !== undefined && jwk.alg !== "RS256") {
		throw new Error(`Unexpected JWK alg: expected "RS256", got "${jwk.alg}"`);
	}
	const key = createPublicKey({ key: jwk as JsonWebKey, format: "jwk" });
	return key.export({ type: "spki", format: "pem" }).toString();
}

/**
 * Creates a JWT verifier with synchronous verification.
 *
 * Wraps fast-jwt's createVerifier with Cloudflare Access specific options.
 * The caller is responsible for creating a new verifier periodically
 * (e.g., when keys rotate).
 */
export function createJwtVerifier(config: JwtVerifierConfig, publicKeyPem: string) {
	return createVerifier({
		key: publicKeyPem,
		algorithms: ["RS256"],
		allowedIss: config.teamDomain,
		allowedAud: config.audience,
		requiredClaims: ["exp", "iss", "aud"],
	});
}

/**
 * Extracts the JWT from the Cf-Access-Jwt-Assertion header.
 * Returns null if the header is missing.
 */
export function extractJwt(headers: Headers): string | null {
	return headers.get(CF_JWT_HEADER);
}

/**
 * Fetches Cloudflare's public keys from the certs endpoint.
 * Returns an array of PEM-encoded public keys, ready for createJwtVerifier.
 */
export async function fetchCloudflareKeys(teamDomain: string): Promise<string[]> {
	const response = await fetch(`${teamDomain}/cdn-cgi/access/certs`);
	if (!response.ok) {
		throw new Error(`Failed to fetch Cloudflare certs: ${response.status}`);
	}
	const jwks = (await response.json()) as { keys: RsaPublicJwk[] };
	return jwks.keys.map(jwkToPem);
}

/** A synchronous JWT verifier function. Throws on invalid tokens. */
export type JwtVerifier = (token: string) => Record<string, unknown>;

/**
 * Fetches Cloudflare's public keys and creates a JWT verifier.
 *
 * This is the main entry point for the plugin. It calls fetchCloudflareKeys
 * to get the PEM keys, then creates a verifier that tries each key until
 * one validates. Call this periodically to pick up rotated keys.
 */
export async function createCloudflareJwtVerifier(config: JwtVerifierConfig): Promise<JwtVerifier> {
	const pems = await fetchCloudflareKeys(config.teamDomain);

	if (pems.length === 0) {
		throw new Error("No keys found in Cloudflare certs response");
	}

	const verifiers = pems.map((pem) => createJwtVerifier(config, pem));

	// Return a verifier that tries each key until one succeeds
	return (token: string): Record<string, unknown> => {
		let lastError: Error | undefined;
		for (const verify of verifiers) {
			try {
				return verify(token) as Record<string, unknown>;
			} catch (error) {
				lastError = error instanceof Error ? error : new Error(String(error));
			}
		}
		throw lastError ?? new Error("Token verification failed");
	};
}
