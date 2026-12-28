// The maker of the plugin's names: each is `<name>.<short>` (writing-plugins.md, step 1). A module of its own that
// imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

// The maker of the plugin's names.
export const cloudflareAccessPlugin = plugin("colin.cloudflare-access");

/** The relay's name: Chord's provenance of the requests it verified (`{ kind: "relayed", relay }`). */
export const CLOUDFLARE_RELAY = "colin.cloudflare-access";

/** The sign-in provider's name (the route prefix under `/_pi-roam/sign-in/`). */
export const CLOUDFLARE_SIGN_IN_PROVIDER = "cloudflare";

/** The sign-in route's path, under the provider's name: its page signs in the person behind the request. */
export const SIGN_IN_ROUTE = "/_pi-roam/sign-in/cloudflare/";

/** Cloudflare Access's own sign-out, at every application's host name: it ends the browser's session there. */
export const ACCESS_LOGOUT = "/cdn-cgi/access/logout";
