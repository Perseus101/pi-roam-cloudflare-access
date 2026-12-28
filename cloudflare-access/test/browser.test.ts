// Signing in and out in a real browser, at a public host name behind a stand-in of Cloudflare's edge and tunnel.
// Runs with `PI_ROAM_BROWSER_TESTS=1` and a Chrome or Chromium (`CHROMIUM_BIN` names one that isn't found), and openssl.

import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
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
	let edge: Edge;
	let browser: Browser | undefined;

	before(async () => {
		restoreFetch = stubCerts(() => Response.json({ keys: [key.jwk] }));
		plugin = await stagePlugin(ROOT);
		edge = await startEdge(key);
		const facet = defineFacet((_host, self) => self.contribute(Http, { hosts: [edge.host] }));
		server = await testServer({ plugins: [plugin.dir], facets: [{ name: "test.public-address", facet }] }, context);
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
		edge.piPort = server.port;
	});

	afterEach(async () => {
		await browser?.close();
	});

	after(async () => {
		await edge?.close();
		await server?.close(context);
		await plugin?.remove();
		restoreFetch();
	});

	/** Opens `path` in a new browser with an Access session of `email`, the logout page taking `logout` ms. */
	async function open(path: string, { logout = 0, email = EMAIL } = {}): Promise<Browser> {
		Object.assign(edge, { email, session: true, delays: { edge: 20, tunnel: 30, logout } });
		edge.requests.length = 0;
		browser = await Browser.start();
		await browser.call("Security.setIgnoreCertificateErrors", { ignore: true });
		await browser.size(DESKTOP);
		// Every document the tab opens, in order.
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `if (window === top) sessionStorage.setItem("test.opened",
				(sessionStorage.getItem("test.opened") ?? "") + location.pathname + " ");`,
		});
		// Not `open`, which waits for this very document: the page leaves it for the sign-in route.
		await browser.call("Page.navigate", { url: edge.origin + path });
		return browser;
	}

	/** Waits for `expression`, over the navigations meanwhile (each drops the page a wait is on). */
	async function eventually(page: Browser, expression: string): Promise<void> {
		while (!(await page.evaluate<boolean>(expression).catch(() => false))) await sleep(50);
	}

	/** Gives the person who has `email` a role. */
	async function giveRole(email: string): Promise<void> {
		const person = await server.host.root(async (ctx) => {
			const flow = await ctx.get(SignInFlow, {});
			return flow.personOf({ provider: CLOUDFLARE_SIGN_IN_PROVIDER, subject: email }, ctx);
		}, context);
		assert.ok(person !== null);
		const things = await thingsStore(server.host, context);
		const by = { kind: "manual" } as const;
		const party = { kind: "person", person } as const;
		await things.setRole({ workspace: things.pi, party, role: "viewer", source: by, by }, context);
	}

	/** Clicks the link or button labelled `label` once it is there. */
	const press = (page: Browser, label: string) =>
		eventually(
			page,
			`(() => {
				const named = (e) => (e.getAttribute("aria-label") ?? e.innerText).trim() === ${JSON.stringify(label)};
				const button = [...document.querySelectorAll("a, button")].find((e) => named(e) && e.checkVisibility());
				button?.click();
				return button !== undefined;
			})()`,
		);

	const SIGNED_IN = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) !== null`;

	it("signs in at the first visit and comes back to the page opened", async () => {
		const page = await open("/w/some-workspace?x=1");
		await eventually(page, `${SIGNED_IN} && location.pathname + location.search === "/w/some-workspace?x=1"`);
		await eventually(page, `document.body.innerText.includes("Ann")`);
		assert.ok(edge.requests.includes("UPGRADE /chord"), "the page's link goes through the tunnel");
	});

	it("tells a newcomer whom to ask", async () => {
		const page = await open("/", { email: "newcomer@example.com" });
		await eventually(page, `document.body.innerText.includes("You have no access yet")`);
		assert.match(await page.evaluate("document.body.innerText"), /Ask \S.* to give you a role/);
		assert.equal(await page.evaluate(SIGNED_IN), false);
		const styles = await page.evaluate(`(() => {
			const button = [...document.querySelectorAll("button")].find((each) => each.checkVisibility());
			return [getComputedStyle(document.querySelector("h1")).fontFamily, getComputedStyle(button).cursor];
		})()`);
		assert.match(String(styles), /Niphra Sans.*pointer/);
		// Once they have a role, trying again lets them in.
		await giveRole("newcomer@example.com");
		await press(page, "Try again");
		await eventually(page, `${SIGNED_IN} && location.pathname === "/"`);
	});

	for (const logout of [0, 1000]) {
		it(`signs out to Cloudflare's logout page, answering in ${logout} ms`, async () => {
			const page = await open("/", { logout });
			await eventually(page, SIGNED_IN);
			await press(page, "Ann, your settings");
			await page.evaluate("sessionStorage.removeItem('test.opened')");
			await press(page, "Sign out");
			await eventually(page, `document.body.innerText.includes(${JSON.stringify(LOGGED_OUT)})`);
			// It stays there.
			await sleep(1500);
			assert.equal(await page.evaluate("location.pathname"), ACCESS_LOGOUT);
			assert.equal(await page.evaluate(SIGNED_IN), false);
			assert.equal(edge.session, false);
			// No page of Pi between the two: it would flash.
			assert.equal(await page.evaluate("sessionStorage.getItem('test.opened')"), `${ACCESS_LOGOUT} `);
		});
	}
});
