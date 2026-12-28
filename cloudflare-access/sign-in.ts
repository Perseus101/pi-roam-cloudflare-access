// The Cloudflare Access sign-in provider, served under `SIGN_IN_ROUTE`: who the request's Access token names is signed
// in as the person who has that email, made at their first sign-in. A person starts without a role, so with no access:
// they are told whom to ask, and sign in once someone gave them one.
//
// Who asks is `accessOf`'s to say (`access.ts`); a session signed out of here signs no one in again.

import { createHash } from "node:crypto";
import { type Ctx, PI_WORKSPACE, SIGN_IN_STORAGE, until } from "@earendil-works/pi-roam/v1";
import { type HttpRequest, type HttpResponse, People, RolePersons } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, type SignInProvider, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { accessOf, type EndedSessions } from "./access.ts";
import type { JwtVerifier } from "./jwt.ts";
import { log } from "./log.ts";
import { messages } from "./messages.ts";
import { CLOUDFLARE_SIGN_IN_PROVIDER, SIGN_IN_ROUTE } from "./plugin.ts";

/** The provider, verifying with what `verifier` answers at each request (`undefined`: none is loaded). */
export function cloudflareSignIn(verifier: () => JwtVerifier | undefined, ended: EndedSessions): SignInProvider {
	const emailOf = (request: HttpRequest) => {
		const access = accessOf(request, verifier());
		return access === undefined || ended.has(access) ? undefined : access.email;
	};
	return {
		name: CLOUDFLARE_SIGN_IN_PROVIDER,
		title: messages.message("cloudflareSignIn"),
		routes: {
			"GET /": async (request) =>
				emailOf(request) === undefined ? REFUSED : { kind: "html", body: page(request.nonce), headers: NO_STORE },
			"POST /": async (request, ctx) => {
				const email = emailOf(request);
				return email === undefined ? REFUSED : signIn(email, request, ctx);
			},
		},
	};
}

const REFUSED: HttpResponse = { kind: "error", status: 403 };

/** Never cached: the answer depends on who asks. */
const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * Signs in the person who has `email`, made now when no one has it: their token, or, without a role, whom to ask (the
 * sign-in made for them ends again, its token never sent).
 */
async function signIn(email: string, request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const flow = await ctx.get(SignInFlow, {});
	const known = await flow.personOf({ provider: CLOUDFLARE_SIGN_IN_PROVIDER, subject: email }, ctx);
	const done = await flow.complete(
		{
			provider: CLOUDFLARE_SIGN_IN_PROVIDER,
			subject: email,
			name: email.slice(0, NAME_MAX),
			makes: "person",
			label: browserLabel(request.headers.get("user-agent")),
			kind: "browser",
		},
		ctx,
	);
	// Removed at this very moment.
	if (done.kind !== "signed-in") return REFUSED;
	const { person, issued } = done;
	if (known === null) log(`New person ${person} created`);
	const roles = await ctx.get(RolePersons, { workspace: PI_WORKSPACE });
	if ((await until(roles.persons, () => true, ctx)).includes(person)) {
		return { kind: "json", value: { token: issued.token }, headers: NO_STORE };
	}
	await (await ctx.get(SignIns, {})).revoke({ person, signIn: issued.signIn }, ctx);
	const owner = await (await ctx.get(People, {})).owner({}, ctx);
	return { kind: "json", status: 403, value: { refused: "no-access", owner: owner.name }, headers: NO_STORE };
}

/** The longest name a person takes. */
const NAME_MAX = 200;

/** What a person's sign-ins list calls this browser: the first of each that its `User-Agent` names. */
function browserLabel(userAgent: string | null): string {
	const first = (names: readonly (readonly [RegExp, string])[]) =>
		names.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
	return [first(BROWSERS), first(SYSTEMS)].filter((name) => name !== undefined).join(" · ");
}

// In this order: Edge also says Chrome, Chrome says Safari, Android says Linux, an iPhone says Mac OS X.
const BROWSERS = [
	[/\bEdg(e|A|iOS)?\//, "Edge"],
	[/\b(Firefox|FxiOS)\//, "Firefox"],
	[/\b(Chrome|CriOS)\//, "Chrome"],
	[/\bSafari\//, "Safari"],
] as const;
const SYSTEMS = [
	[/\bAndroid\b/, "Android"],
	[/\biPhone\b/, "iPhone"],
	[/\biPad\b/, "iPad"],
	[/\bMac OS X\b/, "Mac"],
	[/\bWindows\b/, "Windows"],
	[/\bLinux\b/, "Linux"],
] as const;

/**
 * The page's look, as Pi Roam's own sign-in pages (`link-page.ts`, `relayed.ts` of its sign-in plugin): centred on the
 * canvas, in the brand's sans and tokens, the button as Elanor's primary one.
 */
const STYLE = `
:root{--semantic-font-family-ui:var(--primitive-font-family-sans-serif)}
body{box-sizing:border-box;display:grid;place-items:center;min-height:100vh;min-height:100dvh;margin:0;padding:1.5rem;
background:var(--semantic-color-background-canvas);color:var(--semantic-color-text-primary);
font:var(--semantic-typography-ui-primary)}
main{max-width:28rem;text-align:center;overflow-wrap:anywhere}
h1{margin:0;font:var(--semantic-typography-heading-app-4)}
p{margin:var(--semantic-dimension-space-gap-small) 0 0}
button{margin-block-start:var(--semantic-dimension-space-gap-large);min-block-size:var(--semantic-dimension-size-large);
padding-inline:var(--semantic-dimension-space-control-padding-inline-small);border:0;cursor:pointer;
border-radius:var(--semantic-dimension-radius-small);background:var(--semantic-color-background-fill-primary);
color:var(--semantic-color-text-on-primary-fill);font:var(--semantic-typography-ui-primary)}
button:hover{background:var(--semantic-color-background-fill-primary-hover)}
button:focus-visible{outline:var(--semantic-dimension-border-width-focus-halo) solid var(--semantic-color-focus-halo)}
[hidden]{display:none}`;

/** What the page's CSP needs for `STYLE`: its hash. */
export const SIGN_IN_PAGE_CSP: Readonly<Record<string, readonly string[]>> = {
	"style-src": [`'sha256-${createHash("sha256").update(STYLE).digest("base64")}'`],
};

/** Where the owner's name goes in the no-access text: a character no name holds. */
const OWNER = "\u0000";

/** Where the chrome keeps the theme this browser chose (its `remembered-theme.ts`); without one, the system's. */
const THEME_STORAGE = "pi.chrome.remembered-theme";

/**
 * The page: its script (the response's `nonce`) posts to the route, keeps the token it answers and
 * opens the page the fragment's `route` names; without a token it shows why. In English: no plugin of the page picks a
 * language here.
 */
function page(nonce: string): string {
	const text = (value: string) => JSON.stringify(value).replaceAll("<", "\\u003c");
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Pi Roam</title>
<script nonce="${nonce}">
const theme = localStorage.getItem(${text(THEME_STORAGE)});
if (theme === "light" || theme === "dark") document.documentElement.dataset.colorScheme = theme;
</script>
<link rel="stylesheet" href="/fonts/elanor/niphra-sans.css">
<link rel="stylesheet" href="/tokens.css">
<style>${STYLE}</style>
</head>
<body>
<main>
<h1 id="title">${messages("signingIn")}</h1>
<p id="hint" hidden></p>
<button id="again" type="button" hidden>${messages("tryAgain")}</button>
</main>
<script nonce="${nonce}">
const element = (id) => document.getElementById(id);
const show = (title, hint) => {
	element("title").textContent = title;
	element("hint").textContent = hint;
	element("hint").hidden = element("again").hidden = false;
};
element("again").addEventListener("click", () => location.reload());
// The fragment is untrusted: only a path of this origin that a URL keeps as it is, and no service route.
const target = () => {
	const route = new URLSearchParams(location.hash.slice(1)).get("route");
	if (route === null || !/^\\/(?![/_])/.test(route)) return "/";
	const url = new URL(location.origin + route);
	return url.origin === location.origin && url.pathname + url.search === route ? route : "/";
};
fetch(${text(SIGN_IN_ROUTE)}, { method: "POST" })
	.then((answer) => (answer.ok || answer.status === 403 ? answer.json() : undefined))
	.catch(() => undefined)
	.then((answer) => {
		if (typeof answer?.token === "string") {
			localStorage.setItem(${text(SIGN_IN_STORAGE)}, answer.token);
			location.replace(target());
		} else if (answer?.refused === "no-access") {
			show(${text(messages("noAccessTitle"))}, ${text(messages("noAccess", OWNER))}.split(${text(OWNER)}).join(answer.owner));
		} else {
			show(${text(messages("signInFailedTitle"))}, ${text(messages("signInFailed"))});
		}
	});
</script>
</body>
</html>
`;
}
