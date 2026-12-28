// The Cloudflare Access sign-in provider, served under `SIGN_IN_ROUTE`: who the request's Access token names is signed
// in as the person who has that email, made at their first sign-in. A person starts without a role, so with no access:
// they are told whom to ask, and sign in once someone gave them one.
//
// SECURITY: the token alone says who asks. It is verified at each request here (its signature, team, application and
// expiry), only at a public host name (Pi Roam's Public address), and its email is read from it: Cloudflare's other
// identity headers are unsigned and never read. Without a verifier everyone is refused.

import { createHash } from "node:crypto";
import { type Ctx, PI_WORKSPACE, SIGN_IN_STORAGE, until } from "@earendil-works/pi-roam/v1";
import { type HttpRequest, type HttpResponse, People, RolePersons } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, type SignInProvider, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { extractJwt, type JwtVerifier } from "./jwt.ts";
import { messages } from "./messages.ts";
import { CLOUDFLARE_SIGN_IN_PROVIDER, SIGN_IN_ROUTE } from "./plugin.ts";

/** The provider, verifying with what `verifier` answers at each request (`undefined`: none is loaded). */
export function cloudflareSignIn(verifier: () => JwtVerifier | undefined): SignInProvider {
	return {
		name: CLOUDFLARE_SIGN_IN_PROVIDER,
		title: messages.message("cloudflareSignIn"),
		routes: {
			"GET /": async (request) =>
				verifiedEmail(request, verifier()) === undefined
					? REFUSED
					: { kind: "html", body: page(request.nonce), headers: NO_STORE },
			"POST /": async (request, ctx) => {
				const email = verifiedEmail(request, verifier());
				return email === undefined ? REFUSED : signIn(email, request, ctx);
			},
		},
	};
}

const REFUSED: HttpResponse = { kind: "error", status: 403 };

/** Never cached: the answer depends on who asks. */
const NO_STORE = { "Cache-Control": "no-store" } as const;

/** The email in `request`'s Access token, lowercased; `undefined` when it proves none. */
function verifiedEmail(request: HttpRequest, verify: JwtVerifier | undefined): string | undefined {
	if (request.provenance.kind !== "remote" || verify === undefined) return undefined;
	const token = extractJwt(request.headers);
	if (token === null) return undefined;
	try {
		const { email } = verify(token);
		// A service token names none.
		return typeof email === "string" && email !== "" ? email.toLowerCase() : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Signs in the person who has `email`, made now when no one has it: their token, or, without a role, whom to ask (the
 * sign-in made for them ends again, its token never sent).
 */
async function signIn(email: string, request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const flow = await ctx.get(SignInFlow, {});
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

const STYLE =
	":root{color-scheme:light dark;font:400 1rem/1.5rem system-ui,sans-serif}" +
	"body{box-sizing:border-box;display:grid;place-items:center;min-height:100vh;margin:0;padding:1.5rem}" +
	"#status{max-width:28rem;margin:0;text-align:center}";

/** What the page's CSP needs for `STYLE`: its hash. */
export const SIGN_IN_PAGE_CSP: Readonly<Record<string, readonly string[]>> = {
	"style-src": [`'sha256-${createHash("sha256").update(STYLE).digest("base64")}'`],
};

/** Where the owner's name goes in the no-access text: a character no name holds. */
const OWNER = "\u0000";

/**
 * The page: its script (the response's `nonce`) posts to the route, keeps the token it answers and opens the page the
 * fragment's `route` names; without a token it says why. In English: no plugin of the page picks a language here.
 */
function page(nonce: string): string {
	const text = (value: string) => JSON.stringify(value).replaceAll("<", "\\u003c");
	return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pi Roam</title>
<style>${STYLE}</style>
<p id="status">${messages("signingIn")}</p>
<script nonce="${nonce}">
const status = document.getElementById("status");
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
			status.textContent = ${text(messages("noAccess", OWNER))}.split(${text(OWNER)}).join(answer.owner);
		} else {
			status.textContent = ${text(messages("signInFailed"))};
		}
	});
</script>
`;
}
