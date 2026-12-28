// Signing in and out in a real browser, at a public host name behind a stand-in of Cloudflare's edge and tunnel.
// Runs with `PI_ROAM_BROWSER_TESTS=1` and a Chrome or Chromium (`CHROMIUM_BIN` names one that isn't found), and openssl.

import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignInFlow } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	BROWSER_SKIP,
	Browser,
	DESKTOP,
	person,
	type TestServer,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { ACCESS_LOGOUT, CLOUDFLARE_SIGN_IN_PROVIDER } from "../plugin.ts";
import { CloudflareConfigStore } from "../store.ts";
import { AUDIENCE, signingKey, stubCerts, TEAM_DOMAIN } from "./cloudflare-stand-in.ts";
import { type Edge, LOGGED_OUT, startEdge } from "./edge.ts";
import { type StagedPlugin, stagePlugin } from "./staged-plugin.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EMAIL = "ann@example.com";
const key = signingKey();

describe("in a browser", { skip: BROWSER_SKIP }, () => {
	let plugin: StagedPlugin;
	let server: TestServer;
	let restoreFetch = () => {};
	let edge: Edge | undefined;
	let browser: Browser | undefined;

	before(async () => {
		restoreFetch = stubCerts(() => Response.json({ keys: [key.jwk] }));
		plugin = await stagePlugin(ROOT);
		server = await testServer({ plugins: [plugin.dir] }, context);
		const { pi } = await thingsStore(server.host, context);
		const ann = await person(server, { name: "Ann", in: [pi] }, context);
		assert.ok(ann.kind === "person");
		await server.host.root(async (ctx) => {
			const identity = { provider: CLOUDFLARE_SIGN_IN_PROVIDER, subject: EMAIL, person: ann.person };
			await (await ctx.get(SignInFlow, {})).identify(identity, ctx);
			const store = await ctx.get(CloudflareConfigStore, {});
			await store.set({ teamDomain: TEAM_DOMAIN, audience: AUDIENCE }, ctx);
		}, context);
		server = await server.restart(context);
	});

	afterEach(async () => {
		await browser?.close();
		await edge?.close();
	});

	after(async () => {
		await server?.close(context);
		await plugin?.remove();
		restoreFetch();
	});

	/** Opens `path` in a new browser, the logout page taking `logout` ms. */
	async function open(path: string, logout: number): Promise<{ edge: Edge; page: Browser }> {
		edge = await startEdge(server.port, key, EMAIL, { edge: 20, tunnel: 30, logout });
		browser = await Browser.start();
		await browser.call("Security.setIgnoreCertificateErrors", { ignore: true });
		await browser.size(DESKTOP);
		// Not `open`, which waits for this very document: the page leaves it for the sign-in route.
		await browser.call("Page.navigate", { url: edge.origin + path });
		return { edge, page: browser };
	}

	/** Waits for `expression`, over the navigations meanwhile (each drops the page a wait is on). */
	async function eventually(page: Browser, expression: string): Promise<void> {
		while (!(await page.evaluate<boolean>(expression).catch(() => false))) await sleep(50);
	}

	/** Clicks the link or button labelled `label` once it is there. */
	const press = (page: Browser, label: string) =>
		eventually(
			page,
			`(() => {
				const named = (e) => (e.getAttribute("aria-label") ?? e.innerText).trim() === ${JSON.stringify(label)};
				const button = [...document.querySelectorAll("a, button")].find(named);
				button?.click();
				return button !== undefined;
			})()`,
		);

	const SIGNED_IN = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) !== null`;

	it("signs in at the first visit and comes back to the page opened", async () => {
		const { edge, page } = await open("/w/some-workspace?x=1", 0);
		await eventually(page, `${SIGNED_IN} && location.pathname + location.search === "/w/some-workspace?x=1"`);
		await eventually(page, `document.body.innerText.includes("Ann")`);
		assert.ok(edge.requests.includes("UPGRADE /chord"), "the page's link goes through the tunnel");
	});

	// Slow enough, the page's reconnect is refused, and reloads it, before the logout answered.
	for (const logout of [0, 1000]) {
		it(`signs out to Cloudflare's logout page, answering in ${logout} ms`, async () => {
			const { edge, page } = await open("/", logout);
			await press(page, "Ann, your settings");
			await press(page, "Sign out");
			await eventually(page, `document.body.innerText.includes(${JSON.stringify(LOGGED_OUT)})`);
			// It stays there.
			await sleep(1500);
			assert.equal(await page.evaluate("location.pathname"), ACCESS_LOGOUT);
			assert.equal(await page.evaluate(SIGNED_IN), false);
			assert.equal(edge.session, false);
		});
	}
});
