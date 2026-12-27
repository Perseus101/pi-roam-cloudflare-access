// Unit tests for Cloudflare Access JWT verification logic (using fast-jwt).
//
// These tests generate real RSA key pairs, sign JWTs, and verify them through
// the SAME createJwtVerifier function used in production.

import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, it } from "node:test";
import { createSigner } from "fast-jwt";
import { CF_JWT_HEADER, createJwtVerifier, extractJwt, type JwtVerifierConfig } from "../jwt.ts";

/** Test configuration. */
const TEST_CONFIG: JwtVerifierConfig = {
	teamDomain: "https://test.cloudflareaccess.com",
	audience: "test-audience-tag",
};

/** Creates a test RSA key pair. Returns PEM strings. */
function createTestKeyPair(): { publicKeyPem: string; privateKeyPem: string } {
	const { publicKey, privateKey } = generateKeyPairSync("rsa", {
		modulusLength: 2048,
		publicKeyEncoding: { type: "spki", format: "pem" },
		privateKeyEncoding: { type: "pkcs8", format: "pem" },
	});
	return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

/** Creates a JWT signed with the given private key using fast-jwt. */
function createSignedJwt(
	privateKeyPem: string,
	options: {
		issuer?: string;
		audience?: string;
		expiresIn?: string | number;
		claims?: Record<string, unknown>;
	} = {},
): string {
	const sign = createSigner({
		key: privateKeyPem,
		algorithm: "RS256",
		iss: options.issuer ?? TEST_CONFIG.teamDomain,
		aud: options.audience ?? TEST_CONFIG.audience,
		expiresIn: options.expiresIn ?? "1h",
	});
	return sign(options.claims ?? { email: "test@example.com", sub: "test-user" });
}

describe("extractJwt", () => {
	it("extracts from Cf-Access-Jwt-Assertion header", () => {
		const headers = new Headers({ [CF_JWT_HEADER]: "header.payload.sig" });
		assert.equal(extractJwt(headers), "header.payload.sig");
	});

	it("returns null when header is missing", () => {
		const headers = new Headers();
		assert.equal(extractJwt(headers), null);
	});

	it("does not read from cookie (header only)", () => {
		const headers = new Headers({ cookie: "CF_Authorization=fake.jwt.value" });
		assert.equal(extractJwt(headers), null);
	});
});

describe("createJwtVerifier", () => {
	it("validates a correctly signed JWT", () => {
		const { publicKeyPem, privateKeyPem } = createTestKeyPair();
		const token = createSignedJwt(privateKeyPem);
		const verifier = createJwtVerifier(TEST_CONFIG, publicKeyPem);

		const payload = verifier(token);
		assert.equal(payload.email, "test@example.com");
		assert.equal(payload.sub, "test-user");
	});

	it("rejects JWT with wrong issuer", () => {
		const { publicKeyPem, privateKeyPem } = createTestKeyPair();
		const token = createSignedJwt(privateKeyPem, { issuer: "https://evil.example.com" });
		const verifier = createJwtVerifier(TEST_CONFIG, publicKeyPem);

		assert.throws(() => verifier(token));
	});

	it("rejects JWT with wrong audience", () => {
		const { publicKeyPem, privateKeyPem } = createTestKeyPair();
		const token = createSignedJwt(privateKeyPem, { audience: "wrong-audience" });
		const verifier = createJwtVerifier(TEST_CONFIG, publicKeyPem);

		assert.throws(() => verifier(token));
	});

	it("rejects expired JWT", () => {
		const { publicKeyPem, privateKeyPem } = createTestKeyPair();
		const token = createSignedJwt(privateKeyPem, { expiresIn: -1000 });
		const verifier = createJwtVerifier(TEST_CONFIG, publicKeyPem);

		assert.throws(() => verifier(token));
	});

	it("rejects JWT signed with wrong key", () => {
		const { publicKeyPem } = createTestKeyPair();
		const { privateKeyPem: otherPrivateKeyPem } = createTestKeyPair();
		const token = createSignedJwt(otherPrivateKeyPem);
		const verifier = createJwtVerifier(TEST_CONFIG, publicKeyPem);

		assert.throws(() => verifier(token));
	});

	it("rejects malformed JWT", () => {
		const { publicKeyPem } = createTestKeyPair();
		const verifier = createJwtVerifier(TEST_CONFIG, publicKeyPem);

		assert.throws(() => verifier("not-a-jwt"));
	});

	it("validates custom claims in payload", () => {
		const { publicKeyPem, privateKeyPem } = createTestKeyPair();
		const token = createSignedJwt(privateKeyPem, {
			claims: { email: "custom@example.com", name: "Test User", groups: ["admin"] },
		});
		const verifier = createJwtVerifier(TEST_CONFIG, publicKeyPem);

		const payload = verifier(token);
		assert.equal(payload.email, "custom@example.com");
		assert.equal(payload.name, "Test User");
		assert.deepEqual(payload.groups, ["admin"]);
	});

	it("rejects empty token", () => {
		const { publicKeyPem } = createTestKeyPair();
		const verifier = createJwtVerifier(TEST_CONFIG, publicKeyPem);

		assert.throws(() => verifier(""));
	});
});
