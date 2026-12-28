// Signing in through Cloudflare Access, end to end: real HTTP requests to a real Pi Roam server with the plugin loaded.
// Each refusal changes one thing of a request that signs in, so it fails for that reason alone.

import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, INVITE_PATH, type PersonId } from "@earendil-works/pi-roam/v1";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { CF_EMAIL_HEADER } from "../contract.server.ts";
import { CF_JWT_HEADER } from "../jwt.ts";
import { CLOUDFLARE_SIGN_IN_PROVIDER, SIGN_IN_ROUTE } from "../plugin.ts";
import { signedOutScript } from "../signed-out.ts";
import { CloudflareConfigStore } from "../store.ts";
import { AUDIENCE, accessToken, signingKey, stubCerts, TEAM_DOMAIN } from "./cloudflare-stand-in.ts";
import { type StagedPlugin, stagePlugin } from "./staged-plugin.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PUBLIC_HOST = "piroam.example.com";
const key = signingKey();

type Headers = Readonly<Record<string, string | undefined>>;
type Answer = { readonly status: number | undefined; readonly body: string };

/**
 * The headers of the request Ann's browser posts at the public host name, as cloudflared forwards it with
 * `httpHostHeader: localhost:<port>`; with `changes` (`undefined` leaves one out).
 */
function forwarded(server: TestServer, changes: Headers = {}): Headers {
	return {
		host: `localhost:${server.port}`,
		origin: `https://${PUBLIC_HOST}`,
		"sec-fetch-site": "same-origin",
		"x-forwarded-for": "203.0.113.9",
		"x-forwarded-host": PUBLIC_HOST,
		"x-forwarded-proto": "https",
		[CF_JWT_HEADER]: accessToken(key),
		[CF_EMAIL_HEADER]: "ann@example.com",
		...changes,
	};
}

/** Requests `path`. `node:http`, since `fetch` sends no `Host` of the caller's. */
function send(server: TestServer, method: string, path: string, headers: Headers, sentBody = ""): Promise<Answer> {
	const sent = Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== undefined));
	return new Promise((resolve, reject) => {
		const req = request({ host: "127.0.0.1", port: server.port, path, method, headers: sent }, (res) => {
			let body = "";
			res.setEncoding("utf8");
			res.on("data", (chunk) => {
				body += chunk;
			});
			res.on("end", () => resolve({ status: res.statusCode, body }));
			res.on("error", reject);
		});
		req.on("error", reject);
		req.end(sentBody);
	});
}

/** Posts to `path`, the plugin's sign-in route by default. */
function post(server: TestServer, headers: Headers, path = SIGN_IN_ROUTE, body = ""): Promise<Answer> {
	return send(server, "POST", path, headers, body);
}

/** Whom the token in `answer` authenticates. */
async function signedInAs(server: TestServer, answer: Answer): Promise<PersonId> {
	assert.equal(answer.status, 200, answer.body);
	const { token } = JSON.parse(answer.body);
	const principal = await server.host.root(async (ctx) => (await ctx.get(SignIns, {})).verify(token, ctx), context);
	assert.ok(principal?.kind === "person", "the token authenticates a person");
	return principal.person;
}

/** The request was refused before anyone was looked up (not the 403 that tells a known caller whom to ask). */
function assertRefused(answer: Answer): void {
	assert.deepEqual(answer, { status: 403, body: "Forbidden" });
}

/** The caller was verified, but has no access here. */
function assertNoAccess(answer: Answer): void {
	assert.equal(answer.status, 403);
	assert.equal(JSON.parse(answer.body).refused, "no-access");
}

/** Stores the configuration, then restarts: the verifier is loaded at the start. */
async function configured(server: TestServer): Promise<TestServer> {
	await server.host.root(async (ctx) => {
		const store = await ctx.get(CloudflareConfigStore, {});
		await store.set({ teamDomain: TEAM_DOMAIN, audience: AUDIENCE }, ctx);
	}, context);
	return server.restart(context);
}

/** Makes a person who has the Cloudflare identity `email`. */
async function personWith(server: TestServer, name: string, email: string, role: boolean): Promise<PersonId> {
	const { pi } = await thingsStore(server.host, context);
	const made = await person(server, { name, in: role ? [pi] : [] }, context);
	assert.ok(made.kind === "person");
	await server.host.root(async (ctx) => {
		const flow = await ctx.get(SignInFlow, {});
		await flow.identify({ provider: CLOUDFLARE_SIGN_IN_PROVIDER, subject: email, person: made.person }, ctx);
	}, context);
	return made.person;
}

describe("signing in through Cloudflare Access", () => {
	let plugin: StagedPlugin;
	let server: TestServer;
	let restoreFetch = () => {};
	let ann: PersonId;
	let bob: PersonId;

	before(async () => {
		restoreFetch = stubCerts(() => Response.json({ keys: [key.jwk] }));
		plugin = await stagePlugin(ROOT);
		server = await testServer({ plugins: [plugin.dir] }, context);
		ann = await personWith(server, "Ann", "ann@example.com", true);
		bob = await personWith(server, "Bob", "bob@example.com", true);
		await personWith(server, "Carol", "carol@example.com", false);
		server = await configured(server);
	});

	after(async () => {
		await server?.close(context);
		await plugin?.remove();
		restoreFetch();
	});

	const signIn = (changes?: Headers) => post(server, forwarded(server, changes));

	/** The changes that make the request another person's, token and header alike. */
	const as = (email: string): Headers => ({
		[CF_JWT_HEADER]: accessToken(key, { email }),
		[CF_EMAIL_HEADER]: email,
	});

	it("signs in the person who has the identity", async () => {
		assert.equal(await signedInAs(server, await signIn()), ann);
		assert.equal(await signedInAs(server, await signIn(as("bob@example.com"))), bob);
	});

	it("ignores the case of the email", async () => {
		assert.equal(await signedInAs(server, await signIn(as("Ann@Example.com"))), ann);
		assert.equal(await signedInAs(server, await signIn({ [CF_EMAIL_HEADER]: "ANN@example.com" })), ann);
	});

	it("gives no access to an unknown email, and makes no person for it", async () => {
		const persons = async () => (await (await thingsStore(server.host, context)).persons(context)).length;
		const count = await persons();
		assertNoAccess(await signIn(as("stranger@example.com")));
		assert.equal(await persons(), count);
	});

	it("gives no access to a person without a role", async () => {
		assertNoAccess(await signIn(as("carol@example.com")));
	});

	const badTokens: Readonly<Record<string, () => string | undefined>> = {
		"a missing token": () => undefined,
		"a malformed token": () => "not-a-jwt",
		"an expired token": () => accessToken(key, { expiresIn: -1000 }),
		"another application's token": () => accessToken(key, { audience: "another-application" }),
		"another team's token": () => accessToken(key, { issuer: "https://other.cloudflareaccess.com" }),
		"a token signed with an unknown key": () => accessToken(signingKey()),
	};
	for (const [name, token] of Object.entries(badTokens)) {
		it(`refuses ${name}, whatever the identity headers say`, async () => {
			assertRefused(await signIn({ [CF_JWT_HEADER]: token() }));
		});
	}

	it("refuses a request without the email header", async () => {
		assertRefused(await signIn({ [CF_EMAIL_HEADER]: undefined }));
	});

	it("signs no one in on a request that was not forwarded", async () => {
		const answer = await signIn({
			origin: undefined,
			"x-forwarded-for": undefined,
			"x-forwarded-host": undefined,
			"x-forwarded-proto": undefined,
		});
		assert.equal(answer.status, 403);
	});

	it("refuses an email header that is not the token's", async () => {
		assertRefused(await signIn({ [CF_EMAIL_HEADER]: "bob@example.com" }));
	});

	it("refuses a token that names no email", async () => {
		assertRefused(await signIn({ [CF_JWT_HEADER]: accessToken(key, { email: null }) }));
	});

	it("gives an invited newcomer their Cloudflare identity, so they sign in from then on", async () => {
		const things = await thingsStore(server.host, context);
		const by = { kind: "manual" } as const;
		const { link } = await things.createInvite({ workspace: things.pi, role: "viewer", by }, context);
		const headers = forwarded(server, { ...as("dave@example.com"), "content-type": "application/json" });
		const joined = await post(server, headers, INVITE_PATH, JSON.stringify({ token: link, name: "Dave" }));
		const dave = await signedInAs(server, joined);
		assert.equal((await things.person(dave, context))?.name, "Dave");
		assert.equal(await signedInAs(server, await signIn(as("dave@example.com"))), dave);
	});

	it("takes a signed-out page to the sign-in route", async () => {
		const navigation = { origin: undefined };
		const page = await send(server, "GET", "/", forwarded(server, navigation));
		assert.equal(page.status, 200);
		assert.ok(page.body.includes(JSON.stringify(signedOutScript.source).replaceAll("<", "\\u003c")));
		// What the script asks before it goes: answered through the tunnel only.
		assert.equal((await send(server, "GET", SIGN_IN_ROUTE, forwarded(server, navigation))).status, 200);
		assert.equal((await send(server, "GET", SIGN_IN_ROUTE, { host: `localhost:${server.port}` })).status, 403);
	});

	it("signs out of Cloudflare Access too, and ends the token", async () => {
		const { token } = JSON.parse((await signIn()).body);
		const signOut = () => post(server, forwarded(server, { authorization: `Bearer ${token}` }), "/_pi-roam/sign-out");
		assert.deepEqual(JSON.parse((await signOut()).body), { leave: "/cdn-cgi/access/logout" });
		assert.equal((await signOut()).status, 401);
	});

	it("honours the token for its own person alone", async () => {
		const { token } = JSON.parse((await signIn()).body);
		const authorization = `Bearer ${token}`;
		const signOut = (changes: Headers) =>
			post(server, forwarded(server, { authorization, ...changes }), "/_pi-roam/sign-out");
		assert.equal((await signOut(as("bob@example.com"))).status, 401);
		assert.equal((await signOut({})).status, 200);
	});

	it("refuses a page of another origin", async () => {
		assertRefused(await signIn({ origin: "https://evil.example.com", "sec-fetch-site": "cross-site" }));
		assertRefused(await signIn({ origin: "https://evil.example.com" }));
	});

	it("refuses a request that names no usable public host", async () => {
		for (const host of [undefined, "", "a.example.com, b.example.com", "piroam.example.com/path", "user@example.com"])
			assertRefused(await signIn({ origin: undefined, "sec-fetch-site": undefined, "x-forwarded-host": host }));
	});

	it("refuses the public name as Host: the tunnel has to rewrite it", async () => {
		assertRefused(await signIn({ host: PUBLIC_HOST }));
	});

	it("reported no errors", () => {
		assert.deepEqual(server.errors, []);
	});
});

describe("without a verifier", () => {
	let plugin: StagedPlugin;
	let server: TestServer;

	before(async () => {
		plugin = await stagePlugin(ROOT);
		server = await testServer({ plugins: [plugin.dir] }, context);
		await personWith(server, "Ann", "ann@example.com", true);
	});

	after(async () => {
		await server?.close(context);
		await plugin?.remove();
	});

	it("refuses everyone until it is configured", async () => {
		assertRefused(await post(server, forwarded(server)));
	});

	it("starts, and refuses everyone, when Cloudflare's keys can't be fetched", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		const restore = stubCerts(() => new Response("down", { status: 503 }));
		try {
			server = await configured(server);
			assertRefused(await post(server, forwarded(server)));
			assert.match(String(logged.mock.calls[0]?.arguments[1]), /503/);
		} finally {
			restore();
		}
	});
});
