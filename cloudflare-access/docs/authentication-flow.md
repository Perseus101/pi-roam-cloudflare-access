# Cloudflare Access Authentication Flow

## Overview

```mermaid
sequenceDiagram
    participant User as User's Browser
    participant CF as Cloudflare Access
    participant PiRoam as Pi Roam Server
    participant Plugin as Cloudflare Plugin

    User->>CF: GET https://piroam.moore.one
    opt No Access session
        CF->>User: Redirect to the identity provider (Google/GitHub)
        User->>CF: Authenticate, get an Access session
    end
    CF->>PiRoam: Forward through the tunnel<br/>Host: piroam.moore.one, Cf-Access-Jwt-Assertion
    PiRoam->>User: The page

    opt No Pi Roam sign-in in this browser
        Note over User: The plugin's script (signed-out.ts) opens<br/>/_pi-roam/sign-in/cloudflare/
        User->>Plugin: POST /_pi-roam/sign-in/cloudflare/
        Plugin->>Plugin: Verify the JWT, read its email
        Plugin->>PiRoam: SignInFlow.complete(): the email's person, made if new
        alt The person has a role
            Plugin->>User: Token, kept in localStorage
            User->>PiRoam: Back to the page, signed in
        else No role yet
            Plugin->>User: 403 "You have no access yet. Ask the owner"
        end
    end
```

## Signing out

1. The page posts to Pi Roam's sign-out route, which ends the sign-in
2. The plugin (`sign-out.ts`) adds to the answer where to leave to, `/cdn-cgi/access/logout`, and the page goes there
3. Cloudflare ends the application's Access session

Until then any page asked for with that Access session, in any tab, is redirected to the logout, and the session signs no
one in. A sign-in ended from elsewhere (another device) sends its tabs to the logout through `signed-out.ts`.

## Key points

- **The JWT is the only proof.** `access.ts` verifies it at each request that relies on it, and reads the email from it,
  never from an unsigned header.
- **New people get no access by themselves.** Their first sign-in makes them a person, to whom the owner gives a role.
- **Public hostname only.** The route refuses requests at `localhost`. The hostname has to be listed under Public
  address, and the tunnel must not rewrite `Host`.

## Components

- **`sign-in.ts`**: the `SignInProvider`, its page and its route
- **`sign-in-page.tsx`**: what that page shows, in Elanor's components; `npm run render` renders it to
  `sign-in-page.generated.ts`, since Pi Roam runs no plugin's page code before a sign-in
- **`signed-out.ts`**: the script that takes signed-out pages to the route. The page has to do it: Pi Roam keeps a sign-in
  in `localStorage`, so the server can't tell from a page's request whether the browser is signed in
- **`sign-out.ts`**: signs out of Cloudflare Access with Pi Roam's own Sign out
- **`access.ts`**: who a request is, by its JWT, and which Access sessions were signed out
- **`jwt.ts`**: Cloudflare's keys and the verification
- **`SignInFlow`**: Pi Roam's mapping of an identity (provider `cloudflare`, the email) to a person
