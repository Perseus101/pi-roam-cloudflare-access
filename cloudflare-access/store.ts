// The Cloudflare Access plugin's store (`colin.cloudflare-access.config-store`): the team domain and audience tag,
// one document of the store's own (one configuration in Pi, so one value), and their change. Server only; it checks
// no caller (the things layer admits the thing's holders).

import { type FacetHost, method, obj, type PiRoamPrincipal, str } from "@earendil-works/pi-roam/v1";
import { ConfigInput } from "./contract.ts";
import { cloudflareAccessPlugin } from "./plugin.ts";

/** The stored configuration: team domain and audience tag. */
const ConfigDoc = cloudflareAccessPlugin.document("config", {
	schema: obj({ teamDomain: str(), audience: str() }),
	version: 1,
	persist: true,
	checkpointWhen: () => true,
	initial: () => ({ teamDomain: "", audience: "" }),
});

/** The configuration store: what the thing and the JWT verifier loader share. */
export const CloudflareConfigStore = cloudflareAccessPlugin.local("config-store", {
	version: 1,
	params: {},
	members: {
		teamDomain: str(),
		audience: str(),
		/** Updates the configuration in the document's commit and returns the updated values. */
		set: method(ConfigInput, ConfigInput),
	},
});

/** Serves `CloudflareConfigStore` on `host`. */
export function serveConfigStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CloudflareConfigStore, (_params, self) => {
		const doc = self.document(ConfigDoc);
		return {
			teamDomain: self.derive([doc], ([{ teamDomain }]) => teamDomain),
			audience: self.derive([doc], ([{ audience }]) => audience),
			set: async ({ teamDomain, audience }, ctx) => {
				await doc.change((draft) => {
					draft.teamDomain = teamDomain;
					draft.audience = audience;
				}, ctx);
				return { teamDomain, audience };
			},
		};
	});
}
