// A stand-in for Cloudflare Access: a team's signing keys, its certs endpoint and the tokens it issues.

import { generateKeyPairSync, type JsonWebKey } from "node:crypto";
import { createSigner } from "fast-jwt";

export const TEAM_DOMAIN = "https://test.cloudflareaccess.com";
export const AUDIENCE = "test-audience-tag";

export interface SigningKey {
	readonly jwk: JsonWebKey;
	readonly privateKeyPem: string;
}

export function signingKey(): SigningKey {
	const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	return {
		jwk: publicKey.export({ format: "jwk" }),
		privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
	};
}

export interface TokenOptions {
	/** `null` for a token that names no email, as a service token's. */
	readonly email?: string | null;
	readonly issuer?: string;
	readonly audience?: string;
	/** Milliseconds; negative for a token that has expired. */
	readonly expiresIn?: number;
}

/** A token signed with `key`, valid for the test team and audience unless `options` say otherwise. */
export function accessToken(key: SigningKey, options: TokenOptions = {}): string {
	const email = options.email === undefined ? "ann@example.com" : options.email;
	return createSigner({
		key: key.privateKeyPem,
		algorithm: "RS256",
		iss: options.issuer ?? TEAM_DOMAIN,
		aud: options.audience ?? AUDIENCE,
		expiresIn: options.expiresIn ?? 3_600_000,
	})({ ...(email === null ? {} : { email }), sub: "user-uuid" });
}

/**
 * Answers the team's certs endpoint with `respond`; every other fetch goes out as before. The test server runs in this
 * process, so the plugin's fetches come here too. Returns what restores the real `fetch`.
 */
export function stubCerts(respond: () => Response): () => void {
	const original = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		return url === `${TEAM_DOMAIN}/cdn-cgi/access/certs` ? respond() : original(input, init);
	};
	return () => {
		globalThis.fetch = original;
	};
}
