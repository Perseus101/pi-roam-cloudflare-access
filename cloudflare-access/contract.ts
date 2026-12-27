// The Cloudflare Access plugin's contract: configuration kind for team domain and audience.
// This appears in Pi Roam's Settings UI.

import { method, obj, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { cloudflareAccessPlugin } from "./plugin.ts";

/** A URL for the Cloudflare Access team domain. */
export const TeamDomain = str({
	min: 1,
	max: 260,
	pattern: "^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$",
});

/** The Application Audience (AUD) tag. */
export const Audience = str({ min: 1, max: 200 });

/** Configuration input for updating settings. */
export const ConfigInput = obj({
	teamDomain: TeamDomain,
	audience: Audience,
});

/**
 * The Cloudflare Access configuration: team domain and audience tag.
 * One seeded thing at Pi, shown in Settings.
 */
export const CloudflareAccessConfig = cloudflareAccessPlugin.thing("config", {
	version: 1,
	seed: { name: "Cloudflare Access", input: {} },
	input: obj({}),
	state: {
		teamDomain: str(),
		audience: str(),
	},
	methods: {
		/** Updates the configuration and returns the updated values. */
		set: method(ConfigInput, ConfigInput),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["teamDomain", "audience"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), gives: ["read", "set"] },
	},
});

/** A config's id. */
export type CloudflareAccessConfigId = string;
