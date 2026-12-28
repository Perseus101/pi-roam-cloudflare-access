// The configuration thing: who may change it, and what it accepts.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { CloudflareAccessConfig } from "../contract.ts";
import { cloudflareAccessPlugin } from "../plugin.ts";
import cloudflareAccessServer from "../server.ts";
import { AUDIENCE, TEAM_DOMAIN } from "./cloudflare-stand-in.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof CloudflareAccessConfig>;
let config: ThingId;

beforeEach(async () => {
	const plugin = { name: cloudflareAccessPlugin.name, root: ROOT, server: cloudflareAccessServer };
	k = await kindServer(plugin, CloudflareAccessConfig, context);
	config = await k.thingIn(k.pi);
});
afterEach(() => k?.close());

it("shows an Admin's change", async () => {
	const ann = await k.person("Ann");
	await k.role(k.pi, config, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, config, async (ref, ctx) => {
		assert.ok(ref.set && ref.teamDomain && ref.audience);
		await ref.set({ teamDomain: TEAM_DOMAIN, audience: AUDIENCE }, ctx);
		await until(ref.teamDomain, (value) => value === TEAM_DOMAIN, within("the team domain", ctx));
		await until(ref.audience, (value) => value === AUDIENCE, within("the audience", ctx));
	});
});

for (const role of ["viewer", "editor"] as const) {
	it(`lets a person with the ${role} role read, not change`, async () => {
		const ann = await k.person("Ann");
		await k.role(k.pi, config, { kind: "person", person: ann.person }, role);
		await k.holding(ann, k.pi, config, async (ref, ctx) => {
			assert.equal(ref.set, undefined);
			assert.ok(ref.teamDomain);
			await until(ref.teamDomain, (value) => value === "", within("the team domain", ctx));
		});
	});
}

it("refuses a team domain that is no https origin, and an empty audience", async () => {
	const ann = await k.person("Ann");
	await k.role(k.pi, config, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, config, async (ref, ctx) => {
		assert.ok(ref.set);
		for (const teamDomain of [
			"",
			"http://team.example.com",
			`${TEAM_DOMAIN}/`,
			`${TEAM_DOMAIN}/path`,
			"team.example.com",
		])
			await refused(ref.set({ teamDomain, audience: AUDIENCE }, ctx), "invalid");
		await refused(ref.set({ teamDomain: TEAM_DOMAIN, audience: "" }, ctx), "invalid");
	});
});
