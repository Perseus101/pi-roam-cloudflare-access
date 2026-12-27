// The Cloudflare Access plugin's Settings part: fields for the team domain
// and audience tag. Changes require a plugin reload to take effect.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { CloudflareAccessConfig } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the settings part reads. */
export const SETTINGS_READ = ["teamDomain", "audience"] as const;

/** The Cloudflare Access settings: team domain and audience tag. */
export function CloudflareAccessSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof CloudflareAccessConfig, typeof SETTINGS_READ>) {
	const { teamDomain, audience } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [draftDomain, setDraftDomain] = useState(teamDomain);
	const [draftAudience, setDraftAudience] = useState(audience);
	const [problem, setProblem] = useState<string>();

	const save = async () => {
		if (edit === undefined || action.pending) return;
		if (!draftDomain.startsWith("https://")) {
			return setProblem(t("invalidDomain"));
		}
		if (draftAudience.trim() === "") {
			return setProblem(t("invalidAudience"));
		}
		setProblem(undefined);
		await action.run((ctx) => edit.set({ teamDomain: draftDomain, audience: draftAudience }, ctx));
	};

	return (
		<Stack align="stretch" gap="small" data-cloudflare-access="">
			<Text>{t("settingsHelp")}</Text>
			<Stack gap="small">
				<Stack gap="xxSmall">
					<Text>{t("teamDomain")}</Text>
					<Input
						value={draftDomain}
						onChange={(e) => setDraftDomain(e.target.value)}
						placeholder="https://your-team.cloudflareaccess.com"
						disabled={edit === undefined}
					/>
					<Text>{t("teamDomainHint")}</Text>
				</Stack>
				<Stack gap="xxSmall">
					<Text>{t("audience")}</Text>
					<Input
						value={draftAudience}
						onChange={(e) => setDraftAudience(e.target.value)}
						placeholder="your-audience-tag"
						disabled={edit === undefined}
					/>
					<Text>{t("audienceHint")}</Text>
				</Stack>
				{problem ? <Text>{problem}</Text> : null}
				{edit === undefined ? null : (
					<Button onClick={save} disabled={action.pending}>
						{t("save")}
					</Button>
				)}
				<Text>{t("reloadNote")}</Text>
			</Stack>
		</Stack>
	);
}
