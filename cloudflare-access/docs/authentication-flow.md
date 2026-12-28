# Cloudflare Access Authentication Flow

## Overview

```mermaid
sequenceDiagram
    participant User as User's Browser
    participant CF as Cloudflare Access
    participant Tunnel as Cloudflare Tunnel
    participant PiRoam as Pi Roam Server
    participant Plugin as Cloudflare Plugin

    Note over User,PiRoam: Initial Request
    User->>CF: GET https://piroam.moore.one
    CF->>CF: Check authentication policy
    alt User not authenticated
        CF->>User: Redirect to IdP (Google/GitHub)
        User->>CF: authenticate with IdP
        CF->>User: Set access token cookie
        User->>CF: GET https://piroam.moore.one (with cookie)
    end
    CF->>CF: Validate token & add headers
    Note over CF: Adds Cf-Access-Jwt-Assertion<br/>Cf-Access-Authenticated-User-Email
    CF->>Tunnel: Forward request + headers
    Tunnel->>PiRoam: Forward to localhost:8799<br/>Host: localhost:8799, X-Forwarded-Host: piroam.moore.one

    Note over PiRoam,Plugin: Pi Roam processes request
    PiRoam->>Plugin: HttpRelay.verify() checks the JWT and that the email is its own
    Plugin->>PiRoam: Request marked as "relayed" provenance
    PiRoam->>PiRoam: Route request to sign-in handler

    alt User needs to sign in
        PiRoam->>User: Signed-out page, whose script opens /_pi-roam/sign-in/cloudflare/
        User->>PiRoam: GET /_pi-roam/sign-in/cloudflare/
        PiRoam->>Plugin: identityOf(request) reads CF headers
        Plugin->>PiRoam: Returns { kind: "identity", provider: "cloudflare", subject: "user@email.com" }
        PiRoam->>PiRoam: SignInFlow.personOf() looks up person
        alt Person exists with role
            PiRoam->>PiRoam: SignInFlow.complete() issues token
            PiRoam->>User: Returns sign-in page with token
            User->>User: Store token in localStorage
            User->>PiRoam: GET / (with token)
            PiRoam->>User: 200 OK - Pi Roam UI
        else Person doesn't exist
            PiRoam->>User: 403 - "No access. Ask owner for invite."
        end
    end
```

## Step-by-step explanation

1. **User visits** `https://piroam.moore.one`
2. **Cloudflare Access** checks if the user has a valid token cookie
   - If not, redirects to the identity provider (Google/GitHub/etc.)
   - After IdP auth, sets a Cloudflare access token
3. **Cloudflare forwards** the request through the tunnel to Pi Roam, adding headers:
   - `Cf-Access-Jwt-Assertion: <signed JWT>`
   - `Cf-Access-Authenticated-User-Email: user@example.com`
   - `X-Forwarded-Host: piroam.moore.one`, with `Host` rewritten to `localhost:8799` (`httpHostHeader`)
4. **Pi Roam's Chord layer** admits the request and marks it as "relayed" provenance (because the plugin's `HttpRelay.verify()` verified the JWT and that the email header is the token's)
5. **If the user needs to sign in**, the plugin's script on the signed-out page (`signed-out.ts`) takes them to `/_pi-roam/sign-in/cloudflare/`
6. **The plugin's `identityOf()`** reads the Cloudflare headers and returns an identity: `{ provider: "cloudflare", subject: "user@example.com" }`
7. **Pi Roam looks up** whether a person exists with that identity
   - If yes and they have a role → issue a sign-in token
   - If no → 403 "No access. Ask owner for an invite."

## Key points

- **New users don't auto-create accounts** — they need to be invited first (like Radius)
- The plugin maps Cloudflare's email to a Pi Roam person via the `SignInFlow` system
- Signing out ends the token, then leaves to `/cdn-cgi/access/logout`, which ends the Cloudflare Access session
- Once signed in, the token is stored in `localStorage` and subsequent requests use it

## Components

- **Chord**: Pi Roam's underlying HTTP/router framework. Handles request routing, provenance tracking, and the relay system for verifying forwarded requests.
- **HttpRelay**: An interface for verifying that a request came through a trusted forwarder (like Cloudflare Tunnel) by checking for secret headers or signatures.
- **RelayedIdentities**: Pi Roam's registry that maps relayed requests to user identities for the sign-in system.
- **SignInFlow**: Pi Roam's system for creating/signing in users based on verified identities.
