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

1. Pi Roam ends the sign-in and loads the page again, signed out
2. The plugin's script sees that this tab was signed in until now, and goes to `/cdn-cgi/access/logout` instead of
   signing in again
3. Cloudflare ends the application's Access session

## Key points

- **The JWT is the only proof.** `sign-in.ts` verifies it at each request to the sign-in route, and reads the email from
  it, never from an unsigned header.
- **New people get no access by themselves.** Their first sign-in makes them a person, to whom the owner gives a role.
- **Public hostname only.** The route refuses requests at `localhost`. The hostname has to be listed under Public
  address, and the tunnel must not rewrite `Host`.

## Components

- **`sign-in.ts`**: the `SignInProvider`, its page and its route
- **`signed-out.ts`**: the script that takes signed-out pages to the route, or to Cloudflare's logout
- **`jwt.ts`**: Cloudflare's keys and the verification
- **`SignInFlow`**: Pi Roam's mapping of an identity (provider `cloudflare`, the email) to a person
