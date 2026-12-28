// Signing in through Cloudflare Access, end to end: real HTTP requests to a real Pi Roam server with the plugin loaded.
// Each refusal changes one thing of a request that signs in, so it fails for that reason alone.

import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, type PersonId, SIGN_OUT_PATH } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { owner, person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { CF_JWT_HEADER } from "../jwt.ts";
import { ACCESS_LOGOUT, CLOUDFLARE_SIGN_IN_PROVIDER, SIGN_IN_ROUTE } from "../plugin.ts";
import { signedOutScript } from "../signed-out.ts";
import { CloudflareConfigStore } from "../store.ts";
import { AUDIENCE, accessToken, signingKey, stubCerts, TEAM_DOMAIN } from "./cloudflare-stand-in.ts";
import { type StagedPlugin, stagePlugin } from "./staged-plugin.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PUBLIC_HOST = "piroam.example.com";
const EMAIL_HEADER = "cf-access-authenticated-user-email";
const key = signingKey();

type Headers = Readonly<Record<string, string | undefined>>;
type Answer = { readonly status: number | undefined; readonly body: string; readonly location?: string | undefined };

/**
 * The headers of the request Ann's browser posts at the public host name, as the tunnel forwards it (its `Host` as the
 * browser sent it); with `changes` (`undefined` leaves one out).
 */
function forwarded(changes: Headers = {}): Headers {
	return {
		host: PUBLIC_HOST,
		origin: `https://${PUBLIC_HOST}`,
		"sec-fetch-site": "same-origin",
		"x-forwarded-for": "203.0.113.9",
		"x-forwarded-proto": "https",
		[CF_JWT_HEADER]: accessToken(key),
		[EMAIL_HEADER]: "ann@example.com",
		...changes,
	};
}

/** Requests `path`. `node:http`, since `fetch` sends no `Host` of the caller's. */
function send(server: TestServer, method: string, path: string, headers: Headers): Promise<Answer> {
	const sent = Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== undefined));
	return new Promise((resolve, reject) => {
		const req = request({ host: "127.0.0.1", port: server.port, path, method, headers: sent }, (res) => {
			let body = "";
			res.setEncoding("utf8");
			res.on("data", (chunk) => {
				body += chunk;
			});
			res.on("end", () => resolve({ status: res.statusCode, body, location: res.headers.location }));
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

/** The request proved no one (not the 403 that tells a known caller whom to ask). */
function assertRefused(answer: Answer): void {
	assert.deepEqual([answer.status, answer.body], [403, "Forbidden"]);
}

/** The person `email` signs in as, `undefined` when no one has it. */
function personOf(server: TestServer, email: string): Promise<PersonId | undefined> {
	return server.host.root(async (ctx) => {
		const flow = await ctx.get(SignInFlow, {});
		return (await flow.personOf({ provider: CLOUDFLARE_SIGN_IN_PROVIDER, subject: email }, ctx)) ?? undefined;
	}, context);
}

/** Makes a person with a role who has the Cloudflare identity `email`. */
async function personWith(server: TestServer, name: string, email: string): Promise<PersonId> {
	const { pi } = await thingsStore(server.host, context);
	const made = await person(server, { name, in: [pi] }, context);
	assert.ok(made.kind === "person");
	await server.host.root(async (ctx) => {
		const flow = await ctx.get(SignInFlow, {});
		await flow.identify({ provider: CLOUDFLARE_SIGN_IN_PROVIDER, subject: email, person: made.person }, ctx);
	}, context);
	return made.person;
}

/** Stores the configuration, then restarts: the verifier is loaded at the start. */
async function configured(server: TestServer): Promise<TestServer> {
	await server.host.root(async (ctx) => {
		const store = await ctx.get(CloudflareConfigStore, {});
		await store.set({ teamDomain: TEAM_DOMAIN, audience: AUDIENCE }, ctx);
	}, context);
	return server.restart(context);
}

/** A server with the plugin, answering at the public host name as with it listed under Public address. */
function start(plugin: StagedPlugin): Promise<TestServer> {
	const facet = defineFacet((_host, self) => self.contribute(Http, { hosts: [PUBLIC_HOST] }));
	return testServer({ plugins: [plugin.dir], facets: [{ name: "test.public-address", facet }] }, context);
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
		server = await start(plugin);
		ann = await personWith(server, "Ann", "ann@example.com");
		bob = await personWith(server, "Bob", "bob@example.com");
		server = await configured(server);
	});

	after(async () => {
		await server?.close(context);
		await plugin?.remove();
		restoreFetch();
	});

	const signIn = (changes?: Headers) => send(server, "POST", SIGN_IN_ROUTE, forwarded(changes));
	const as = (email: string): Headers => ({
		[CF_JWT_HEADER]: accessToken(key, { email }),
		[EMAIL_HEADER]: email,
	});
	const liveSignIns = (email: string) =>
		server.host.root(async (ctx) => {
			const { rows } = await ctx.get(SignIns, {});
			return (await rows.ofIdentity.page({ provider: CLOUDFLARE_SIGN_IN_PROVIDER, subject: email }, 10, ctx)).items
				.length;
		}, context);

	it("signs in the person who has the token's email, whatever its case", async () => {
		assert.equal(await signedInAs(server, await signIn()), ann);
		assert.equal(await signedInAs(server, await signIn(as("bob@example.com"))), bob);
		assert.equal(await signedInAs(server, await signIn(as("Ann@Example.com"))), ann);
	});

	it("goes by the token alone, never by the unsigned email header", async () => {
		assert.equal(await signedInAs(server, await signIn({ [EMAIL_HEADER]: "bob@example.com" })), ann);
		assert.equal(await signedInAs(server, await signIn({ [EMAIL_HEADER]: undefined })), ann);
	});

	it("makes a newcomer a person once, with no access until they get a role", async (t) => {
		const logged = t.mock.method(console, "log", () => {});
		const email = "dave@example.com";
		const things = await thingsStore(server.host, context);
		const count = (await things.persons(context)).length;
		assert.equal(await personOf(server, email), undefined);

		const asked = await signIn(as(email));
		assert.equal(asked.status, 403);
		const machineOwner = await owner(server, context);
		assert.ok(machineOwner.kind === "person");
		assert.deepEqual(JSON.parse(asked.body), { refused: "no-access", owner: machineOwner.name });
		assert.equal(await liveSignIns(email), 0);
		const dave = await personOf(server, email);
		assert.ok(dave !== undefined);
		assert.equal((await things.person(dave, context))?.name, email);

		// Asking again makes no one else.
		assert.equal((await signIn(as(email))).status, 403);
		assert.equal((await things.persons(context)).length, count + 1);

		const by = { kind: "manual" } as const;
		const party = { kind: "person", person: dave } as const;
		await things.setRole({ workspace: things.pi, party, role: "viewer", source: by, by }, context);
		assert.equal(await signedInAs(server, await signIn(as(email))), dave);
		// Logged when made, and at no sign-in after.
		const lines = logged.mock.calls.map((call) => String(call.arguments[0]));
		const created = lines.filter((line) => line.endsWith(` [Cloudflare Access] New person ${dave} created`));
		assert.equal(created.length, 1);
		assert.match(created[0] ?? "", /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z /);
		assert.ok(!lines.some((line) => line.includes(email)), "no email is logged");
	});

	it("makes one person of two first sign-ins at once", async () => {
		const things = await thingsStore(server.host, context);
		const count = (await things.persons(context)).length;
		await Promise.all([signIn(as("erin@example.com")), signIn(as("erin@example.com"))]);
		assert.equal((await things.persons(context)).length, count + 1);
	});

	const badTokens: Readonly<Record<string, () => string | undefined>> = {
		"a missing token": () => undefined,
		"a malformed token": () => "not-a-jwt",
		"an expired token": () => accessToken(key, { email: "new@example.com", expiresIn: -1000 }),
		"another application's token": () => accessToken(key, { email: "new@example.com", audience: "another" }),
		"another team's token": () =>
			accessToken(key, { email: "new@example.com", issuer: "https://other.cloudflareaccess.com" }),
		"a token signed with an unknown key": () => accessToken(signingKey(), { email: "new@example.com" }),
		"a token that names no email": () => accessToken(key, { email: null }),
	};
	for (const [name, token] of Object.entries(badTokens)) {
		it(`refuses ${name}, and makes no one`, async () => {
			const headers = { [CF_JWT_HEADER]: token(), [EMAIL_HEADER]: "new@example.com" };
			assertRefused(await signIn(headers));
			assertRefused(await send(server, "GET", SIGN_IN_ROUTE, forwarded({ ...headers, origin: undefined })));
			assert.equal(await personOf(server, "new@example.com"), undefined);
		});
	}

	it("signs no one in but at a public host name Pi Roam allows", async () => {
		assertRefused(await signIn({ host: "other.example.com", origin: "https://other.example.com" }));
		const local = { host: `localhost:${server.port}`, origin: `http://localhost:${server.port}` };
		assertRefused(await signIn({ ...local, "x-forwarded-for": undefined, "x-forwarded-proto": undefined }));
	});

	it("refuses a page of another origin", async () => {
		assertRefused(await signIn({ origin: "https://evil.example.com", "sec-fetch-site": "cross-site" }));
		assertRefused(await signIn({ origin: "https://evil.example.com" }));
	});

	it("takes a signed-out page to the sign-in route", async () => {
		const page = await send(server, "GET", "/", forwarded({ origin: undefined }));
		assert.equal(page.status, 200);
		assert.ok(page.body.includes(JSON.stringify(signedOutScript.source).replaceAll("<", "\\u003c")));
		// What the script asks before it goes.
		assert.equal((await send(server, "GET", SIGN_IN_ROUTE, forwarded({ origin: undefined }))).status, 200);
	});

	it("signs out of Access too, and lets that session in no more", async () => {
		// One Access session: the same token in each request.
		const session = as("bob@example.com");
		const opens = (path: string, changes: Headers = session) =>
			send(server, "GET", path, forwarded({ origin: undefined, ...changes }));
		const { token } = JSON.parse((await signIn(session)).body);
		const signOut = () =>
			send(server, "POST", SIGN_OUT_PATH, forwarded({ ...session, authorization: `Bearer ${token}` }));
		assert.equal((await opens("/")).status, 200);

		const out = await signOut();
		assert.equal(out.status, 200);
		assert.deepEqual(JSON.parse(out.body), { leave: ACCESS_LOGOUT });
		assert.equal((await signOut()).status, 401);

		for (const path of ["/", "/w/some-workspace?x=1"]) {
			const page = await opens(path);
			assert.deepEqual([page.status, page.location], [302, ACCESS_LOGOUT]);
		}
		assertRefused(await opens(SIGN_IN_ROUTE));
		assertRefused(await signIn(session));

		// Someone else's session, and the next one of the same person.
		assert.equal((await opens("/", as("ann@example.com"))).status, 200);
		const next = { [CF_JWT_HEADER]: accessToken(key, { email: "bob@example.com", expiresIn: 7_200_000 }) };
		assert.equal((await opens("/", next)).status, 200);
		assert.equal(await signedInAs(server, await signIn(next)), bob);
	});

	it("leaves a sign-out without an Access session as it is", async () => {
		const { token } = JSON.parse((await signIn()).body);
		const headers = { [CF_JWT_HEADER]: undefined, authorization: `Bearer ${token}` };
		assert.equal((await send(server, "POST", SIGN_OUT_PATH, forwarded(headers))).status, 204);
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
		server = await start(plugin);
		await personWith(server, "Ann", "ann@example.com");
	});

	after(async () => {
		await server?.close(context);
		await plugin?.remove();
	});

	it("refuses everyone until it is configured", async () => {
		assertRefused(await send(server, "POST", SIGN_IN_ROUTE, forwarded()));
	});

	it("starts, and refuses everyone, when Cloudflare's keys can't be fetched", async (t) => {
		const logged = t.mock.method(console, "error", () => {});
		const restore = stubCerts(() => new Response("down", { status: 503 }));
		try {
			server = await configured(server);
			assertRefused(await send(server, "POST", SIGN_IN_ROUTE, forwarded()));
			assert.match(
				String(logged.mock.calls[0]?.arguments[0]),
				/Z \[Cloudflare Access\] Failed to load JWT verifier: .*503/,
			);
		} finally {
			restore();
		}
	});
});
