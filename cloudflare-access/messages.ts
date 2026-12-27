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
		tickRead: "Read",
		tickEdit: "Edit",
		configTitle: "Cloudflare Access",
		teamDomain: "Team Domain",
		teamDomainHint: "Your Cloudflare Access team domain (e.g., https://your-team.cloudflareaccess.com)",
		audience: "Audience (AUD) Tag",
		audienceHint: "The Application Audience tag from your Access application",
	},
	de: {
		plugin: "Cloudflare Access",
		cloudflareSignIn: "Mit Cloudflare Access anmelden",
		signingIn: "Mit Cloudflare Access anmelden…",
		noAccess: "Kein Zugang. Bitte {owner} um eine Einladung.",
		signInFailed: "Anmeldung fehlgeschlagen. Seite neu laden oder Administrator kontaktieren.",
		tickRead: "Lesen",
		tickEdit: "Bearbeiten",
		configTitle: "Cloudflare Access",
		teamDomain: "Team-Domain",
		teamDomainHint: "Ihre Cloudflare Access Team-Domain (z.B. https://your-team.cloudflareaccess.com)",
		audience: "Audience (AUD) Tag",
		audienceHint: "Der Application Audience Tag Ihrer Access-Anwendung",
	},
});
