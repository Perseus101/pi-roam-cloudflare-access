// Signing out of Pi Roam at the public host name signs out of Cloudflare Access too: with the Access session still
// alive, the next page would sign the visitor in again.
//
// Pi Roam's own sign-out route answers, and the answer then names Cloudflare's logout as where the page leaves to. Ending
// a sign-in also closes the page's link, and the page may load again before it left: any page asked for with an Access
// session that was signed out is sent to the logout as well, in every tab.

import { SIGN_OUT_PATH } from "@earendil-works/pi-roam/v1";
import type { HttpResponse, HttpWrap } from "@earendil-works/pi-roam/v1/server";
import { accessOf, type EndedSessions } from "./access.ts";
import type { JwtVerifier } from "./jwt.ts";
import { ACCESS_LOGOUT } from "./plugin.ts";

/** Never cached: the answer depends on who asks. */
const NO_STORE = { "Cache-Control": "no-store" } as const;
const TO_LOGOUT: HttpResponse = { kind: "redirect", to: ACCESS_LOGOUT, headers: NO_STORE };

/** The routes Pi Roam serves its page at. */
const PAGES = ["GET /", "GET /*"] as const;

/** The wraps around Pi Roam's sign-out and page routes; `ended` learns the sessions signed out. */
export function signOutWraps(verifier: () => JwtVerifier | undefined, ended: EndedSessions): readonly HttpWrap[] {
	return [
		{
			name: "cloudflare-logout",
			phase: "transform",
			scope: "all",
			route: `POST ${SIGN_OUT_PATH}`,
			wrap: async (request, next) => {
				const answer = await next(request);
				// 204: signed out, with nowhere else to go.
				if (answer.kind !== "json" || answer.status !== 204) return answer;
				const access = accessOf(request, verifier());
				if (access === undefined) return answer;
				ended.add(access);
				return { kind: "json", value: { leave: ACCESS_LOGOUT }, headers: NO_STORE };
			},
		},
		...PAGES.map(
			(route): HttpWrap => ({
				name: `cloudflare-logout ${route}`,
				phase: "transform",
				scope: "all",
				route,
				wrap: async (request, next) => {
					const access = accessOf(request, verifier());
					return access !== undefined && ended.has(access) ? TO_LOGOUT : next(request);
				},
			}),
		),
	];
}
