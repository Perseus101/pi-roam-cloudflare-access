// Who a request is, by its Cloudflare Access token, and which Access sessions someone signed out of here.
//
// SECURITY: the token alone says who asks. It is verified at each request (its signature, team, application and
// expiry), only at a public host name (Pi Roam's Public address), and its email is read from it: Cloudflare's other
// identity headers are unsigned and never read. Without a verifier everyone is refused.

import { createHash } from "node:crypto";
import type { HttpRequest } from "@earendil-works/pi-roam/v1/server";
import { extractJwt, type JwtVerifier } from "./jwt.ts";

/** A verified Access session. */
export interface Access {
	/** Whose it is, lowercased. */
	readonly email: string;
	/** Which session it is: its token's hash. Access keeps one token for as long as a session lasts. */
	readonly session: string;
	/** When its token expires, in seconds since the epoch. */
	readonly expires: number;
}

/** The Access session behind `request`; `undefined` when it proves none. */
export function accessOf(request: HttpRequest, verify: JwtVerifier | undefined): Access | undefined {
	if (request.provenance.kind !== "remote" || verify === undefined) return undefined;
	const token = extractJwt(request.headers);
	if (token === null) return undefined;
	try {
		const { email, exp } = verify(token);
		// A service token names none.
		if (typeof email !== "string" || email === "" || typeof exp !== "number") return undefined;
		const session = createHash("sha256").update(token).digest("base64");
		return { email: email.toLowerCase(), session, expires: exp };
	} catch {
		return undefined;
	}
}

/** The Access sessions signed out of here, each until its token expires. In memory: a restart forgets them. */
export class EndedSessions {
	readonly #expiries = new Map<string, number>();

	add({ session, expires }: Access): void {
		const now = Date.now() / 1000;
		for (const [ended, expiry] of this.#expiries) if (expiry < now) this.#expiries.delete(ended);
		this.#expiries.set(session, expires);
	}

	has({ session }: Access): boolean {
		return this.#expiries.has(session);
	}
}
