// Texts for the Cloudflare Access plugin.

import { cloudflareAccessPlugin } from "./plugin.ts";

/** The plugin's texts, by key. */
export const messages = cloudflareAccessPlugin.messages({
	en: {
		plugin: "Cloudflare Access",
		cloudflareSignIn: "Sign in with Cloudflare Access",
		signingIn: "Signing in with Cloudflare Access…",
		noAccess: "No access. Ask {owner} for an invite.",
		signInFailed: "Sign-in failed. Reload the page or ask an administrator.",
	},
	de: {
		plugin: "Cloudflare Access",
		cloudflareSignIn: "Mit Cloudflare Access anmelden",
		signingIn: "Mit Cloudflare Access anmelden…",
		noAccess: "Kein Zugang. Bitte {owner} um eine Einladung.",
		signInFailed: "Anmeldung fehlgeschlagen. Seite neu laden oder Administrator kontaktieren.",
	},
});
