// The signed-out page's script, run against stand-ins of what it uses of the browser.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { PAGE_SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { ACCESS_LOGOUT, SIGN_IN_ROUTE } from "../plugin.ts";
import { signedOutScript } from "../signed-out.ts";

type Answer = { readonly ok: boolean; readonly redirected: boolean };

/**
 * Runs the script on the page at `url`, the sign-in route answering `answer`, in a tab keeping `stored`: what it asked,
 * and where it went.
 */
async function run(url: string, answer: () => Promise<Answer>, stored = new Map<string, string>()) {
	const { hostname, pathname, search } = new URL(url);
	const asked: string[] = [];
	const went: string[] = [];
	runInNewContext(signedOutScript.source, {
		location: { hostname, pathname, search, replace: (to: string) => went.push(to) },
		sessionStorage: {
			getItem: (name: string) => stored.get(name) ?? null,
			removeItem: (name: string) => stored.delete(name),
		},
		fetch: (path: string) => {
			asked.push(path);
			return answer();
		},
	});
	await new Promise(setImmediate);
	return { asked, went };
}

const accepted = async () => ({ ok: true, redirected: false });

describe("the signed-out page", () => {
	it("goes to the sign-in route, keeping the page to come back to", async () => {
		const { asked, went } = await run("https://piroam.example.com/w/abc?x=1&y=2", accepted);
		assert.deepEqual(asked, [SIGN_IN_ROUTE]);
		const [to] = went;
		assert.ok(to !== undefined && went.length === 1);
		const url = new URL(to, "https://piroam.example.com");
		assert.equal(url.pathname, SIGN_IN_ROUTE);
		// Read as the route's page reads it.
		assert.equal(new URLSearchParams(url.hash.slice(1)).get("route"), "/w/abc?x=1&y=2");
	});

	it("logs a tab that was signed in out of Access, once", async () => {
		const stored = new Map([[PAGE_SIGN_IN_STORAGE, "id.secret"]]);
		const page = "https://piroam.example.com/";
		assert.deepEqual((await run(page, accepted, stored)).went, [ACCESS_LOGOUT]);
		assert.deepEqual((await run(page, accepted, stored)).went, [`${SIGN_IN_ROUTE}#route=%2F`]);
	});

	it("stays when the route refuses, sends it elsewhere or can't be reached", async () => {
		const page = "https://piroam.example.com/";
		assert.deepEqual((await run(page, async () => ({ ok: false, redirected: false }))).went, []);
		assert.deepEqual((await run(page, async () => ({ ok: true, redirected: true }))).went, []);
		assert.deepEqual((await run(page, () => Promise.reject(new TypeError("Failed to fetch")))).went, []);
	});

	it("does not ask on loopback", async () => {
		for (const host of ["localhost", "127.0.0.1", "[::1]"])
			assert.deepEqual((await run(`http://${host}:8799/`, accepted)).asked, []);
	});
});
