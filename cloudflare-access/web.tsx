// The Cloudflare Access plugin on the page: its Settings part for configuring
// the team domain and audience tag.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { LockIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CloudflareAccessConfig } from "./contract.ts";
import { messages } from "./messages.ts";
import { CloudflareAccessSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, CloudflareAccessConfig, {
		title: messages.message("configTitle"),
		icon: LockIcon,
		views: [],
		configuration: true,
		settings: { component: CloudflareAccessSettings, read: ["teamDomain", "audience"] },
	});
	self.contribute(Translations, messages.translations);
});
