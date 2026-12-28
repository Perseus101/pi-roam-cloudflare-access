# Cloudflare Access

Integrates [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/applications/access/) authentication
with Pi Roam's user accounts, so users who authenticate through Cloudflare Access (Google, GitHub, etc.) can sign in to
Pi Roam without another password.

## How it works

1. **Cloudflare Access** authenticates users and forwards their requests through your tunnel with a signed JWT
   (`Cf-Access-Jwt-Assertion`) and the user's email (`Cf-Access-Authenticated-User-Email`)
2. **This plugin** contributes an `HttpRelay` that verifies the JWT and admits the request at your public host name
3. **The sign-in system** maps the email to a Pi Roam person through the `RelayedIdentities` registry

## Security

A request is admitted only when its JWT is signed by one of your team's keys, is for your application, has not expired,
and names the same email as the email header. Without a configuration, or while Cloudflare's keys can't be fetched at
the start, every forwarded request is refused.

Make sure your Cloudflare Access policy requires authentication for the hostname your tunnel serves.

## Configuration

1. Create a Cloudflare Access application for your hostname (e.g., `piroam.yourdomain.com`)
2. Set up a Cloudflare Tunnel to your Pi Roam server that **rewrites the `Host` header** to the server's own address,
   port included. Pi Roam refuses the requests otherwise. In the dashboard this is the public hostname's
   **HTTP Host Header**; in cloudflared's configuration file:

   ```yaml
   ingress:
     - hostname: piroam.yourdomain.com
       service: http://localhost:8799
       originRequest:
         httpHostHeader: localhost:8799
     - service: http_status:404
   ```

   cloudflared then passes the public name on as `X-Forwarded-Host`, which the plugin reads.
3. Install this plugin and apply it
4. In Pi Roam's Settings, under **Cloudflare Access**, enter your team domain
   (`https://your-team.cloudflareaccess.com`) and the application's audience (AUD) tag, then reload the plugin

## Signing in

- **The first time**, a person opens a Pi Roam invite link at the public hostname. That gives them their Cloudflare
  email as their identity. The owner too: at the public hostname the machine's owner is not recognized, so invite
  yourself.
- **In a new browser** after that, open any page of `https://piroam.yourdomain.com`: it signs them in and comes back to
  that page.
- **Signing out** ends the Pi Roam sign-in and the application's Cloudflare Access session
  (`/cdn-cgi/access/logout`). Your team's or identity provider's own session may live on, and sign them in again without
  asking when they come back.

## Installation

```sh
pi-roam plugin install /path/to/cloudflare-access
pi-roam apply
```
