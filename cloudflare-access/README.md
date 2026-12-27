# Cloudflare Access

Integrates [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/applications/access/) authentication
with Pi Roam's user accounts, so users who authenticate through Cloudflare Access (Google, GitHub, etc.) are
automatically signed in to Pi Roam.

## How it works

1. **Cloudflare Access** authenticates users and forwards requests to your Pi Roam server with
   `Cf-Access-Authenticated-User-*` headers
2. **This plugin** contributes an `HttpRelay` that recognizes these headers and marks requests with
   relay provenance
3. **The sign-in system** uses the `RelayedIdentities` registry to map Cloudflare identities to Pi Roam persons
4. Users are automatically signed in when they access Pi Roam through the Cloudflare Tunnel

## Security

This plugin relies on Cloudflare Access's documented behavior of:

- Stripping any client-supplied `Cf-Access-*` headers before adding its own authenticated values
- Only adding these headers after successful authentication

Make sure your Cloudflare Access policy requires authentication for the hostname your tunnel serves.

## Configuration

1. Set up a Cloudflare Tunnel pointing to your Pi Roam server (default: `http://localhost:8799`)
2. Create a Cloudflare Access policy for your hostname (e.g., `piroam.yourdomain.com`)
3. Add `piroam.yourdomain.com` to Pi Roam's **Public address** settings
4. Install this plugin and apply it

Users authenticating through Cloudflare Access will now be able to sign in to Pi Roam automatically.

## Installation

```sh
pi-roam plugin install /path/to/cloudflare-access
pi-roam apply
```
