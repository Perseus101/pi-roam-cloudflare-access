// Signing in through Cloudflare Access, end to end: real HTTP requests to a real Pi Roam server with the plugin loaded.
// Each refusal changes one thing of a request that signs in, so it fails for that reason alone.

import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, type PersonId } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { CF_EMAIL_HEADER, CF_UUID_HEADER } from "../contract.server.ts";
import { CF_JWT_HEADER } from "../jwt.ts";
import { CLOUDFLARE_SIGN_IN_PROVIDER } from "../plugin.ts";
import { CloudflareConfigStore } from "../store.ts";
import { AUDIENCE, accessToken, signingKey, stubCerts, TEAM_DOMAIN } from "./cloudflare-stand-in.ts";
import { type StagedPlugin, stagePlugin } from "./staged-plugin.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PUBLIC_HOST = "piroam.example.com";
const key = signingKey();

type Headers = Readonly<Record<string, string | undefined>>;
type Answer = { readonly status: number | undefined; readonly body: string };

/** The headers of Ann's request as the tunnel forwards it, with `changes` (`undefined` leaves one out). */
function forwarded(server: TestServer, changes: Headers = {}): Headers {
	return {
		host: `localhost:${server.port}`,
		"x-forwarded-for": "203.0.113.9",
		"x-forwarded-proto": "https",
		[CF_JWT_HEADER]: accessToken(key),
		[CF_EMAIL_HEADER]: "ann@example.com",
		[CF_UUID_HEADER]: "user-uuid",
		...changes,
	};
}

/** Posts to the plugin's sign-in route. `node:http`, since `fetch` sends no `Host` of the caller's. */
function postSignIn(server: TestServer, headers: Headers): Promise<Answer> {
	const sent = Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== undefined));
	return new Promise((resolve, reject) => {
		const path = `/_pi-roam/sign-in/${CLOUDFLARE_SIGN_IN_PROVIDER}/`;
		const req = request({ host: "127.0.0.1", port: server.port, path, method: "POST", headers: sent }, (res) => {
			let body = "";
			res.setEncoding("utf8");
			res.on("data", (chunk) => {
				body += chunk;
			});
			res.on("end", () => resolve({ status: res.statusCode, body }));
			res.on("error", reject);
		});
		req.on("error", reject);
		req.end();
	});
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

/** The public address's allowed host, as an owner lists it in Settings. */
const publicAddress = defineFacet((_host, self) => self.contribute(Http, { hosts: [PUBLIC_HOST] }));

describe("signing in through Cloudflare Access", () => {
	let plugin: StagedPlugin;
	let server: TestServer;
	let restoreFetch = () => {};
	let ann: PersonId;
	let bob: PersonId;

	before(async () => {
		restoreFetch = stubCerts(() => Response.json({ keys: [key.jwk] }));
		plugin = await stagePlugin(ROOT);
		const options = { plugins: [plugin.dir], facets: [{ name: "test.public-address", facet: publicAddress }] };
		server = await testServer(options, context);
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

	const post = (changes?: Headers) => postSignIn(server, forwarded(server, changes));

	/** The changes that make the request another person's, token and header alike. */
	const as = (email: string): Headers => ({
		[CF_JWT_HEADER]: accessToken(key, { email }),
		[CF_EMAIL_HEADER]: email,
	});

	it("signs in the person who has the identity", async () => {
		assert.equal(await signedInAs(server, await post()), ann);
		assert.equal(await signedInAs(server, await post(as("bob@example.com"))), bob);
	});

	it("ignores the case of the email", async () => {
		assert.equal(await signedInAs(server, await post(as("Ann@Example.com"))), ann);
		assert.equal(await signedInAs(server, await post({ [CF_EMAIL_HEADER]: "ANN@example.com" })), ann);
	});

	it("gives no access to an unknown email, and makes no person for it", async () => {
		const persons = async () => (await (await thingsStore(server.host, context)).persons(context)).length;
		const count = await persons();
		assertNoAccess(await post(as("stranger@example.com")));
		assert.equal(await persons(), count);
	});

	it("gives no access to a person without a role", async () => {
		assertNoAccess(await post(as("carol@example.com")));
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
			assertRefused(await post({ [CF_JWT_HEADER]: token() }));
		});
	}

	it("refuses a request without the identity headers", async () => {
		assertRefused(await post({ [CF_EMAIL_HEADER]: undefined }));
		assertRefused(await post({ [CF_UUID_HEADER]: undefined }));
	});

	it("signs no one in on a request that was not forwarded", async () => {
		const answer = await post({ "x-forwarded-for": undefined, "x-forwarded-proto": undefined });
		assert.equal(answer.status, 403);
	});

	it("refuses an email header that is not the token's", async () => {
		assertRefused(await post({ [CF_EMAIL_HEADER]: "bob@example.com" }));
	});

	it("refuses a token that names no email", async () => {
		assertRefused(await post({ [CF_JWT_HEADER]: accessToken(key, { email: null }) }));
	});

	// Known bug: this says what should happen, and fails until it does (a `todo` does not fail the run).

	it(
		"signs in a browser at the public host name",
		{
			todo: "Pi Roam asks relays only about loopback hosts, so the relay never sees a request with the public Host",
		},
		async () => {
			const browser = { host: PUBLIC_HOST, origin: `https://${PUBLIC_HOST}`, "sec-fetch-site": "same-origin" };
			assert.equal(await signedInAs(server, await post(browser)), ann);
		},
	);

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
		assertRefused(await postSignIn(server, forwarded(server)));
	});

	it("starts, and refuses everyone, when Cloudflare's keys can't be fetched", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		const restore = stubCerts(() => new Response("down", { status: 503 }));
		try {
			server = await configured(server);
			assertRefused(await postSignIn(server, forwarded(server)));
			assert.match(String(logged.mock.calls[0]?.arguments[1]), /503/);
		} finally {
			restore();
		}
	});
});
