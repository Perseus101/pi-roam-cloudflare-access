// Texts for the Cloudflare Access plugin.

import { cloudflareAccessPlugin } from "./plugin.ts";

/** The plugin's texts, by key. */
export const messages = cloudflareAccessPlugin.messages({
	en: {
		plugin: "Cloudflare Access",
		cloudflareSignIn: "Sign in with Cloudflare Access",
		signingIn: "Signing in with Cloudflare Access…",
		noAccessTitle: "You have no access yet",
		noAccess: (owner: string) => `Ask ${owner} to give you a role, then try again.`,
		signInFailedTitle: "Sign-in failed",
		signInFailed: "Try again, or ask an administrator.",
		tryAgain: "Try again",
		tickRead: "Read",
		tickEdit: "Edit",
		configTitle: "Cloudflare Access",
		teamDomain: "Team Domain",
		teamDomainHint: "Your Cloudflare Access team domain (e.g., https://your-team.cloudflareaccess.com)",
		audience: "Audience (AUD) Tag",
		audienceHint: "The Application Audience tag from your Access application",
		settingsHelp: "Configure Cloudflare Access authentication. A plugin reload is required after saving changes.",
		invalidDomain: "Team domain must start with https://",
		invalidAudience: "Audience tag cannot be empty",
		save: "Save",
		reloadNote: "Changes take effect after reloading the plugin.",
	},
	de: {
		plugin: "Cloudflare Access",
		cloudflareSignIn: "Mit Cloudflare Access anmelden",
		signingIn: "Mit Cloudflare Access anmelden…",
		noAccessTitle: "Noch kein Zugang",
		noAccess: (owner: string) => `Bitte ${owner} um eine Rolle und versuche es dann erneut.`,
		signInFailedTitle: "Anmeldung fehlgeschlagen",
		signInFailed: "Versuche es erneut oder kontaktiere einen Administrator.",
		tryAgain: "Erneut versuchen",
		tickRead: "Lesen",
		tickEdit: "Bearbeiten",
		configTitle: "Cloudflare Access",
		teamDomain: "Team-Domain",
		teamDomainHint: "Ihre Cloudflare Access Team-Domain (z.B. https://your-team.cloudflareaccess.com)",
		audience: "Audience (AUD) Tag",
		audienceHint: "Der Application Audience Tag Ihrer Access-Anwendung",
		settingsHelp:
			"Cloudflare Access Authentifizierung konfigurieren. Ein Plugin-Neuladen ist nach dem Speichern erforderlich.",
		invalidDomain: "Team-Domain muss mit https:// beginnen",
		invalidAudience: "Audience Tag darf nicht leer sein",
		save: "Speichern",
		reloadNote: "Änderungen werden nach dem Neuladen des Plugins wirksam.",
	},
});
