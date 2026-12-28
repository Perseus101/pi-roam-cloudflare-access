// The verifier built from Cloudflare's certs endpoint: key rotation, and every bad answer refused.

import assert from "node:assert/strict";
import { createHmac, createPublicKey } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import { createSigner } from "fast-jwt";
import { createCloudflareJwtVerifier } from "../jwt.ts";
import { AUDIENCE, accessToken, signingKey, stubCerts, TEAM_DOMAIN } from "./cloudflare-stand-in.ts";

const CONFIG = { teamDomain: TEAM_DOMAIN, audience: AUDIENCE };
const current = signingKey();
const next = signingKey();
const foreign = signingKey();

describe("createCloudflareJwtVerifier", () => {
	let restore = () => {};
	afterEach(() => restore());

	it("accepts tokens of every published key, as during a rotation, and no other", async () => {
		restore = stubCerts(() => Response.json({ keys: [current.jwk, next.jwk] }));
		const verify = await createCloudflareJwtVerifier(CONFIG);
		assert.equal(verify(accessToken(current)).email, "ann@example.com");
		assert.equal(verify(accessToken(next)).email, "ann@example.com");
		assert.throws(() => verify(accessToken(foreign)), { code: "FAST_JWT_INVALID_SIGNATURE" });
	});

	it("refuses an unsigned token", async () => {
		restore = stubCerts(() => Response.json({ keys: [current.jwk] }));
		const verify = await createCloudflareJwtVerifier(CONFIG);
		const [, payload] = accessToken(current).split(".");
		const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
		assert.throws(() => verify(`${header}.${payload}.`));
	});

	it("refuses a token signed with the public key as an HMAC secret", async () => {
		restore = stubCerts(() => Response.json({ keys: [current.jwk] }));
		const verify = await createCloudflareJwtVerifier(CONFIG);
		const pem = createPublicKey({ key: current.jwk, format: "jwk" }).export({ type: "spki", format: "pem" });
		// By hand: fast-jwt's signer refuses a public key as a secret.
		const [header, payload] = [
			{ alg: "HS256", typ: "JWT" },
			{ iss: TEAM_DOMAIN, aud: AUDIENCE, exp: 9_999_999_999 },
		].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"));
		const signature = createHmac("sha256", pem).update(`${header}.${payload}`).digest("base64url");
		assert.throws(() => verify(`${header}.${payload}.${signature}`));
	});

	it("refuses a token that never expires", async () => {
		restore = stubCerts(() => Response.json({ keys: [current.jwk] }));
		const verify = await createCloudflareJwtVerifier(CONFIG);
		const sign = createSigner({ key: current.privateKeyPem, algorithm: "RS256", iss: TEAM_DOMAIN, aud: AUDIENCE });
		assert.throws(() => verify(sign({ email: "ann@example.com" })), { code: "FAST_JWT_MISSING_REQUIRED_CLAIM" });
	});

	it("rejects when the endpoint answers with an error", async () => {
		restore = stubCerts(() => new Response("down", { status: 503 }));
		await assert.rejects(createCloudflareJwtVerifier(CONFIG), /503/);
	});

	it("rejects when the endpoint publishes no keys", async () => {
		restore = stubCerts(() => Response.json({ keys: [] }));
		await assert.rejects(createCloudflareJwtVerifier(CONFIG), /No keys found/);
	});

	it("rejects a key of another type or algorithm", async () => {
		restore = stubCerts(() => Response.json({ keys: [{ ...current.jwk, kty: "EC" }] }));
		await assert.rejects(createCloudflareJwtVerifier(CONFIG), /expected "RSA"/);
		restore();
		restore = stubCerts(() => Response.json({ keys: [{ ...current.jwk, alg: "RS512" }] }));
		await assert.rejects(createCloudflareJwtVerifier(CONFIG), /expected "RS256"/);
	});
});
