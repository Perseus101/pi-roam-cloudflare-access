# Cloudflare Access

Integrates [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/applications/access/) authentication
with Pi Roam's user accounts, so users who authenticate through Cloudflare Access (Google, GitHub, etc.) can sign in to
Pi Roam without another password.

## How it works

1. **Cloudflare Access** authenticates users and forwards their requests through your tunnel with a signed JWT
   (`Cf-Access-Jwt-Assertion`)
2. **A signed-out page** at your public hostname takes the visitor to this plugin's sign-in route
3. **The route** verifies the JWT and signs in the person who has its email, made at their first sign-in

The plugin acts only at the public hostname: `localhost` and Pi Roam's other ways to sign in work as before.

## Security

Someone is signed in only when their JWT is signed by one of your team's keys, is for your application and has not
expired. The email comes from the JWT; Cloudflare's other identity headers are never read. Without a configuration, or
while Cloudflare's keys can't be fetched at the start, the route refuses everyone.

The JWT is checked **when signing in**. After that the browser has a Pi Roam sign-in like any other, so taking someone
out of your Access policy keeps them out of the public hostname but does not end that sign-in: remove the person in Pi
Roam too. Make sure Pi Roam's port can be reached only through the tunnel, and that your Access policy requires
authentication for the whole hostname.

## Configuration

1. Create a Cloudflare Access application for your hostname (e.g., `piroam.yourdomain.com`)
2. Set up a Cloudflare Tunnel from that hostname to your Pi Roam server (default: `http://localhost:8799`). Leave the
   **HTTP Host Header** (`httpHostHeader`) unset: Pi Roam has to see the public hostname.
3. Add `piroam.yourdomain.com` to Pi Roam's **Public address** settings
4. Install this plugin and apply it
5. In Pi Roam's Settings, under **Cloudflare Access**, enter your team domain
   (`https://your-team.cloudflareaccess.com`) and the application's audience (AUD) tag, then reload the plugin

## Signing in

- **The first time**, opening `https://piroam.yourdomain.com` makes a Pi Roam person named by the email. They have no
  access yet and are told to ask the owner, who gives that person a role; reloading the page then signs them in.
- **After that**, any page there signs them in and comes back to that page.
- **The owner's own email** gets a person of its own too, apart from the machine's owner. Give it a role from a browser
  that is signed in as the owner.
- **Someone who joined by an invite link** is another person than the one their email makes.
- **Signing out** ends the Pi Roam sign-in and the application's Cloudflare Access session
  (`/cdn-cgi/access/logout`). Your team's or identity provider's own session may live on, and sign them in again without
  asking when they come back.

## Installation

```sh
pi-roam plugin install /path/to/cloudflare-access
pi-roam apply
```
