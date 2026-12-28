// What the sign-in route's page shows, in Elanor's components as Pi Roam's own signed-out page. Pi Roam runs no plugin's
// page code before a sign-in, and a server facet has no Elanor, so it is rendered ahead of time:
// `npm run render` writes `sign-in-page.generated.ts`, which `sign-in.ts` serves. Run it after a change here, to these
// messages, or of Pi Roam's version.

import { Button, EmptyState, Layout } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import { messages } from "./messages.ts";

/** Where the owner's name goes in a message: a character no name holds. */
const OWNER = "\u0000";

/** The page: "Signing in…", with what its script shows instead when there is no token to sign in with. */
export function SignInPage() {
	const [before, after] = messages("noAccess", OWNER).split(OWNER);
	return (
		<Layout.Root>
			<Layout.Main>
				<State id="signing-in" title={messages("signingIn")} />
				<State id="no-access" hidden title={messages("noAccessTitle")} action={messages("tryAgain")}>
					{before}
					<strong id="owner" />
					{after}
				</State>
				<State id="failed" hidden title={messages("signInFailedTitle")} action={messages("tryAgain")}>
					{messages("signInFailed")}
				</State>
			</Layout.Main>
		</Layout.Root>
	);
}

function State(props: {
	readonly id: string;
	readonly title: string;
	readonly hidden?: boolean;
	/** The label of the button that loads the page again; none without one. */
	readonly action?: string;
	readonly children?: ReactNode;
}) {
	return (
		<EmptyState.Root id={props.id} hidden={props.hidden}>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={1}>{props.title}</EmptyState.Title>
					{props.children === undefined ? null : <EmptyState.Description>{props.children}</EmptyState.Description>}
				</EmptyState.Copy>
				{props.action === undefined ? null : (
					<EmptyState.Actions>
						<Button data-again="">{props.action}</Button>
					</EmptyState.Actions>
				)}
			</EmptyState.Body>
		</EmptyState.Root>
	);
}
