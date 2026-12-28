// Behavior tests for the Cloudflare Access plugin's server facet.
//
// These tests use testServer() which loads plugins as production does,
// rather than pluginFacet() which builds them with stricter rules.
//
// Run with: npm test

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { type StagedPlugin, stagePlugin } from "./staged-plugin.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

describe("Cloudflare Access server facet", () => {
	let plugin: StagedPlugin;
	let server: TestServer;

	before(async () => {
		plugin = await stagePlugin(ROOT);
	});

	after(async () => {
		await plugin.remove();
	});

	beforeEach(async () => {
		server = await testServer({ plugins: [plugin.dir] }, context);
	});

	afterEach(async () => {
		await server.close(context);
	});

	it("loads the plugin without errors", async () => {
		assert.ok(server, "server should start");
		assert.ok(server.port > 0, "server should have a port");
	});

	it("has no plugin errors", async () => {
		assert.equal(server.errors.length, 0, "no server errors");
		assert.equal(server.pageErrors.length, 0, "no page errors");
	});
});
