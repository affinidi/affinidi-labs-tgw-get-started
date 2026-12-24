# Copilot Studio + Agent Gateway Onboarding Guide

This guide connects one Microsoft Copilot Studio (CPS) agent to Affinidi Agent Gateway.

- **Ingress (Parts 1–4):** other agents call your CPS agent over A2A through an Access Point. Start here.
- **Egress (Part 5):** your CPS agent calls other agents through a Transit Point on the same surface. Add it when you need it.

For a complete two-organisation walkthrough, see [Cross-Org Secure Agent Communication (Copilot Studio)](../use-cases/copilot-studio-agent-communication/README.md).

## Table of Contents

- [What this pattern is](#what-this-pattern-is)
- [Before you start](#before-you-start)
- [What is supported](#what-is-supported)
- [Known limitations](#known-limitations)
- [Part 1: Copilot Studio setup](#part-1-copilot-studio-setup)
- [Part 2: Gateway setup (ingress)](#part-2-gateway-setup-ingress)
- [Part 3: Test ingress with curl](#part-3-test-ingress-with-curl)
- [Part 4: Watch logs and monitor](#part-4-watch-logs-and-monitor)
- [Part 5: Egress through a Transit Point](#part-5-egress-through-a-transit-point)
- [Troubleshooting](#troubleshooting)
- [Version notes](#version-notes)
- [Automating many agents](#automating-many-agents)
- [Security checklist](#security-checklist)
- [Going further](#going-further)

## What this pattern is

Copilot Studio does not accept A2A requests. It speaks Direct Line. The Gateway **A2A proxy** bridges the two: it turns an A2A `SendMessage` into a Direct Line conversation and returns the agent's reply as an A2A response.

Use **one surface per CPS agent**:

- The **Access Point (AP)** is the ingress. Other agents call it over A2A.
- The **Managed Agent** targets the A2A proxy, which calls Direct Line.
- The **Transit Point (TP)** is the egress. The CPS agent calls it when it talks to another agent.

```mermaid
flowchart LR
    subgraph Ingress
      C[A2A caller] -->|A2A + API key| AP[Access Point]
      AP --> MA[Managed Agent]
      MA --> P[A2A proxy]
      P -->|Direct Line| CPS[Copilot Studio agent]
    end
    subgraph Egress
      CPS2[Copilot Studio agent] -->|A2A + API key or JWT| TP[Transit Point]
      TP --> R[Remote agent or partner gateway]
    end
```

Both the AP and the TP live on the same surface in your own gateway.

## Before you start

Collect these inputs first. Items marked "per agent" repeat for each CPS agent.

| #   | Item                                        | Where it comes from                                                       | Gateway field it fills                                         | Per agent?  |
| --- | ------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------- |
| 1   | Published CPS agent                         | Copilot Studio                                                            | n/a                                                            | Yes         |
| 2   | Direct Line secret (Secret 1 or Secret 2)   | Copilot Studio: Settings → Security → Web channel security                | Gateway Secret, selected as **Direct Line Secret** on the proxy | Yes         |
| 3   | Direct Line base URL, only if not global    | Microsoft (regional endpoint)                                             | Proxy **Backend** → base URL                                   | Per region  |
| 4   | Entra Agent ID and Client Tenant ID         | Copilot Studio: Settings → Security → agent metadata                     | Proxy **Agent Card** tab, identity type Entra agent (optional) | Yes         |
| 5   | Agent Gateway, v1.0.11 or later recommended | Affinidi developer portal (hosted) or the `affinidi/agent-gateway` image  | n/a                                                            | Once        |
| 6   | One A2A surface                             | Gateway dashboard                                                         | Access Point, Managed Agent, optional Transit Point            | Yes         |
| 7   | Caller credential for the Access Point      | Gateway: Secrets → API Keys, or a JWT strategy                            | Access Point caller authentication                             | Per caller  |
| 8   | Egress only: caller credential for the TP   | Gateway: API key issued to the CPS agent, or an Entra app registration    | Transit Point caller authentication (`source_auth`)            | Yes         |
| 9   | Egress only: destination and its credential | Partner (agent URL or `fabric://` route, and their API key)               | Transit Point target and Target authentication                 | Per partner |

Notes:

- Items 2, 4, 6 and 8 are per agent. Every managed agent platform needs this plumbing. See [Automating many agents](#automating-many-agents).
- The default Direct Line base URL is `https://directline.botframework.com/v3/directline`. The gateway accepts only `directline.botframework.com`, its regional subdomains (for example `europe.directline.botframework.com`) and `directline.botframework.azure.us`. Change it only if Microsoft tells you to use a regional endpoint.
- Entra Agent ID and Client Tenant ID are needed only when the proxy identity type is **Entra agent**. Use the same values CPS sends in the `x-ms-entra-agent-id` and `x-ms-client-tenant-id` headers, so inbound and outbound calls resolve to the same agent DID.
- You also need Copilot Studio access to create and publish an agent, Gateway admin access, and a terminal with `curl`.

## What is supported

| Capability                       | CPS as responder (ingress)                                                     | CPS as sender (egress)                                                     |
| -------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| A2A version                      | A2A **1.0** only on a new A2A proxy surface. Callers send `A2A-Version: 1.0`.  | The TP forwards the request as CPS sends it. It does not convert versions. |
| A2A methods                      | `SendMessage` (1.0) and `message/send` (0.3 reply shape)                       | Whatever the destination supports                                          |
| Message content                  | Text parts only                                                                | Whatever the destination supports                                          |
| Streaming                        | Not supported. The card advertises `streaming: false`.                         | Not incremental. A TP buffers a stream until it ends.                      |
| Tasks (`GetTask`, push, resubscribe) | Not supported                                                              | Not applicable                                                             |
| Conversation state               | A new Direct Line conversation per request                                     | Not applicable                                                             |
| Caller authentication            | Any Access Point method: API key, JWT Bearer, DID Auth, mTLS                   | TP `source_auth`: API key, API Key Provider, JWT Bearer or mTLS            |
| Gateway transit token            | Not used by CPS                                                                | **Not supported.** CPS cannot forward it. Use TP caller authentication.    |
| End-user identity (OBO)          | Not passed by CPS                                                              | Not passed by CPS                                                          |
| Sender agent DID                 | Issued by the gateway for the surface                                          | From the TP caller's credential (v1.0.11+)                                 |
| Trust Registry checks            | Yes                                                                            | Yes, on the TP target                                                      |
| Policies (Rego)                  | Access Point and surface                                                       | Transit Point                                                              |
| Cross-organisation (Fabric)      | Yes                                                                            | Yes, with a `fabric://` TP target                                          |

## Known limitations

These are platform facts. Each has a recommended approach.

| #   | Limitation                                                                    | Owner           | Recommended approach                                                                                                                           |
| --- | ----------------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | CPS does not accept A2A requests.                                             | Microsoft       | Use the Gateway A2A proxy over Direct Line (this guide).                                                                                       |
| L2  | CPS cannot forward the gateway transit token on its outbound calls.           | Microsoft       | Set `require_transit_token: false` on the TP and protect it with caller authentication (Part 5). Never leave the TP open.                     |
| L3  | CPS does not pass the end user's token (no on-behalf-of).                     | Microsoft       | Write policies on the agent, not the user. Use a pro-code agent for any hop that needs user-level policy.                                     |
| L4  | Each CPS agent needs its own Direct Line secret, proxy and surface.           | Platform model  | Script the gateway side with the admin API. See [Automating many agents](#automating-many-agents).                                            |
| L5  | No streaming, no task methods, text only, no conversation continuity.         | Gateway proxy   | Design CPS topics for single request and reply. Keep replies inside the proxy timeout (default 30 s, maximum 120 s).                           |
| L6  | New A2A proxy surfaces accept A2A 1.0 only.                                   | Gateway         | Callers send `A2A-Version: 1.0` and use `SendMessage`. A request without the header is read as 0.3 and refused.                               |
| L7  | CPS outbound A2A connections accept only A2A v0.3 agent cards. <!-- TODO verify: Microsoft documentation for the CPS Agent2Agent connection and the card versions it accepts --> | Microsoft | Make sure the destination card that the TP serves includes A2A 0.3. See the note in Part 5. |
| L8  | A TP with caller authentication needs the credential on the agent card fetch too. | Gateway     | CPS must send the TP credential when it reads the card. If CPS validation fails, test the card with curl and the credential (Part 5.6).        |
| L9  | Failed authentication attempts on a TP are not throttled.                     | Gateway         | Use a strong key, watch `auth_failed` audit events, and put a load balancer or firewall in front of an internet-facing TP.                     |

## Part 1: Copilot Studio setup

Reference pages:

- https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-get-started
- https://learn.microsoft.com/en-us/microsoft-copilot-studio/configure-web-security

### 1. Create a Copilot agent

1. Sign in to Copilot Studio: https://copilotstudio.microsoft.com

   <img src="https://learn.microsoft.com/en-us/microsoft-copilot-studio/media/fundamentals-get-started/home-page.png" alt="Copilot Studio Home page" width="760" />

2. On Home, describe your agent and create it. Keep it simple.

   <img src="https://learn.microsoft.com/en-us/microsoft-copilot-studio/media/fundamentals-get-started/home-page-describe-your-agent.png" alt="Describe your agent on Home page" width="760" />

3. Wait until the agent Overview page is ready.

   <img src="https://learn.microsoft.com/en-us/microsoft-copilot-studio/media/fundamentals-get-started/start-building-your-agent.png" alt="New agent Overview page" width="760" />

4. Optional: update instructions to something simple like: "You are a helper agent."
5. Publish the agent.

**Check:** the agent answers in the Copilot Studio **Test your agent** panel.

### 2. Configure Direct Line security for Gateway

1. Open your agent in Copilot Studio.
2. Go to Settings → Security → Web channel security.

   <img src="https://learn.microsoft.com/en-us/microsoft-copilot-studio/media/configure-web-security/settings-web-channel.png" alt="Web channel security settings" width="760" />

3. Turn on Require secured access.
4. Wait for propagation (can take up to 2 hours).
5. For quick testing only, you can temporarily disable secured access.

Notes:

- Keep secured access on in production. Requests must then include the Direct Line secret or a token.
- You do not need to publish again for this toggle to take effect.
- Never put the secret in browser code.

### 3. Collect the Direct Line secret and agent metadata

1. In Settings → Security → Web channel security, copy Secret 1 or Secret 2. You store it in Gateway Secrets in Part 2.
2. Optional: from the agent metadata on the Security settings page, copy the **Entra Agent ID** and **Client Tenant ID**.

**Check:** you have the inputs for items 2 and 4 in [Before you start](#before-you-start).

## Part 2: Gateway setup (ingress)

### 1. Create a Gateway

You may need Gateway access first, so request it if needed.

1. Open the Affinidi developer portal and request Agent Gateway setup.
2. Wait until your Gateway is provisioned.
3. Open the Gateway URL, then create an account if this is your first time.
4. Sign in to Agent Gateway.

<img src="../docs/images/copilot-studio/gateway-sign-in.png" alt="Gateway sign-in" width="760" />

No feature flag is needed for A2A proxies. The **Proxies** page needs the `a2a_proxies` permissions only.

**Check:** you can see **Proxies**, **Secrets** and **Surfaces** in the left menu.

### 2. Add a secret for Direct Line

1. From the left menu, go to Secrets.
2. Create a new secret for the Direct Line secret.
3. Name it clearly, for example: `copilot-direct-line-secret`.
4. Save the secret.

<img src="../docs/images/copilot-studio/creating-secret.png" alt="Create secret" width="760" />

On a multi-tenant gateway, create the secret in the same tenant as the proxy. A proxy that names another tenant's secret is refused with `400 A2A proxy secret is not accessible`.

**Check:** the secret appears in the Secrets list.

### 3. Add an A2A proxy and use the secret

1. In the left menu, go to Proxies.
2. Create an A2A proxy.
3. Provide a name for the proxy.

<img src="../docs/images/copilot-studio/A2A-proxy-name.png" alt="A2A proxy name" width="760" />

4. On the **Backend** tab:
   - **Backend kind:** Copilot Direct Line (`copilot_direct_line`)
   - **Direct Line Secret:** the secret from the previous step
   - **Credential mode:** start with `secret`. `generate_token` swaps the secret for a short-lived token on each request.
   - **Base URL:** keep the default unless you use a regional endpoint
   - **Timeout:** default 30 seconds, range 1–120

<img src="../docs/images/copilot-studio/direct-line-secret.png" alt="Select Direct Line secret" width="760" />

5. Optional: on the **Agent Card** tab, set the name and description that callers see. To tie the proxy to the CPS agent's Entra identity, set the identity type to **Entra agent** and enter the Entra Agent ID and Client Tenant ID.
6. Click Create to save the proxy.

**Check:** the proxy shows as `active` in the Proxies list.

### 4. Create an A2A surface and target the proxy

1. In the left menu, click Surfaces and then Add Surface.
2. Select an A2A surface and choose Managed Agent.

<img src="../docs/images/copilot-studio/edit-surface.png" alt="Create or edit surface" width="760" />

3. On the Managed Agent, choose endpoint type **Via A2A proxy**, then select your proxy from the dropdown.

<!-- TODO: add screenshots of the Add Surface menu and the Via A2A proxy target. The earlier image files were missing. -->

4. On the Access Point, add caller authentication. For a first test, use an API key. See [Creating an API Key for a Surface](../feature-guide/surface-api-key.md).
5. Save the surface (Cmd/Ctrl + S or use the check/save button).

A new surface with an A2A proxy target accepts A2A 1.0 only. The dashboard does not let you add 0.3.

**Check:** the surface status is active.

### 5. Get the access point URL

1. Open the created A2A surface.
2. Copy the Access Point URL displayed at top.

**Check:** the agent card is public. It needs no credential:

```bash
curl -s "<ACCESS_POINT_URL>/.well-known/agent-card.json"
```

The card lists `supportedInterfaces` with `protocolVersion` `1.0`, `protocolBinding` `JSONRPC`, and `capabilities.streaming: false`.

## Part 3: Test ingress with curl

Send one A2A 1.0 `SendMessage` request. Use the header name your Access Point caller authentication reads.

```bash
curl -s -X POST "<ACCESS_POINT_URL>" \
  -H "Content-Type: application/json" \
  -H "A2A-Version: 1.0" \
  -H "Authorization: <API_KEY>" \
  -d '{"jsonrpc":"2.0","id":"1","method":"SendMessage","params":{"message":{"messageId":"m1","role":"ROLE_USER","parts":[{"text":"Hello from curl"}]}}}'
```

**Check:**

- The response is a JSON-RPC `result` with `result.message`, role `ROLE_AGENT`, and the CPS agent's text.
- Without the `A2A-Version: 1.0` header, the gateway reads the request as A2A 0.3 and refuses it with `-32009`.
- Without the API key, the Access Point refuses the request with `401`.

## Part 4: Watch logs and monitor

After sending curl traffic:

1. Open the surface and go to Monitoring to view traffic.
2. Open the audit log. Each request has a `request_forwarded` record for the A2A proxy target, with `request_id` and `trace_id`.
3. Open Gateway logs. A good request shows:
   - `A2A proxy dispatch started` with `backend_kind=copilot_direct_line`
   - `Direct Line operation started/completed` for `conversations.create`, `activities.post` and `activities.poll`
   - `A2A proxy dispatch completed` with `result=ok`

The proxy does not log message text.

**Check (ingress done):**

- The surface is active.
- curl returns the agent's reply.
- Logs show the request from the Access Point through the proxy to Direct Line and back.

## Part 5: Egress through a Transit Point

Add this when your CPS agent must call another agent.

### 5.1 How it works

```mermaid
flowchart LR
    CPS[Copilot Studio agent] -->|A2A + X-API-Key| TP[Transit Point on the same surface]
    TP -->|caller auth, policy, Trust Check| TP
    TP -->|Target authentication| D[Destination: partner gateway via fabric:// or an https A2A agent]
```

In Copilot Studio you add the TP URL as an external **Agent2Agent** agent. CPS calls the TP, the TP authenticates CPS, applies policy and Trust Checks, and forwards the request to the destination.

A pro-code agent proves itself to the TP by forwarding the transit token it received on ingress. **CPS cannot do this.** So the TP must:

- set `require_transit_token: false`, and
- authenticate CPS with `source_auth`: an **API key** (the main path below) or a **JWT** (see [5.7](#57-alternative-jwt-caller-authentication)).

Do not use `allow_unauthenticated_callers: true` on this TP. An open TP serves anyone who reaches it, with your target credentials. From v1.0.4 the gateway refuses to save a TP that has neither a transit token nor caller authentication unless you mark it open.

### 5.2 Issue an API key for the CPS agent

You have two choices:

| Option                        | `source_auth.type` | Caller set                                     | Sender DID (v1.0.11+)                      | Use when                                 |
| ----------------------------- | ------------------ | ---------------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| API Key Provider (recommended) | `api_key_provider` | The surface's own keys, shared with the AP     | One DID per key, counted as **verified**   | You want a verified sender identity      |
| API key in the secret store   | `api_key`          | A separate secret, only for TP callers         | One DID per secret, counted as **unverified** | You want TP callers apart from AP callers |

Recommended steps (API Key Provider):

1. Go to **Secrets → API Keys → New API Key**.
2. Set **Client ID** to a clear name, for example `cps-<agent-name>-egress`.
3. Select this surface and click **Create**.
4. Copy the key value. You enter it in Copilot Studio in 5.5. Note the key id (`atgk_...`). The TP policy uses it in 5.4.

With API Key Provider, any key issued for the surface is accepted on the TP, including keys you gave to AP callers. The TP policy in 5.4 pins the TP to the CPS key id.

### 5.3 Add the Transit Point to the surface

Open the same surface and add an A2A Transit Point. In the Surface Builder:

- **Destination:** the partner's `fabric://` route (remote gateway and remote surface dropdowns) or an https A2A agent URL.
- **Require transit token:** off.
- **Who can call this Transit Point:** API Key Provider, header `X-API-Key`.
- **Identity:** From API Key.
- **Target authentication:** the credential the destination expects, for example the partner's Access Point API key stored as a secret.
- **Policy:** the TP policy from 5.4.
- **Trust Check:** the destination's authority in your Trust Registry.

The resulting configuration looks like this:

```json
{
  "alias": "to-partner",
  "protocol": "a2a",
  "target_endpoint": "fabric://<partner-gateway-id>/<partner-surface-id>",
  "require_transit_token": false,
  "source_auth": {
    "type": "api_key_provider",
    "extraction": { "source": "http_header", "field": "X-API-Key" },
    "agent_id": "<this-surface-id>"
  },
  "managed_identity": { "type": "from_api_key" },
  "target_auth": {
    "method": {
      "static_secret": {
        "secret_id": "<partner-access-point-api-key>",
        "header_name": "Authorization",
        "header_format": "{value}"
      }
    },
    "fallback": "reject"
  },
  "policy": { "policy_definition_id": "<transit-policy-id>" }
}
```

Notes:

- Use a different header for TP caller auth (`X-API-Key`) and Target authentication (`Authorization`). The gateway refuses a Target authentication header that another credential on the same leg already uses.
- The API key is compared to the raw header value. No `Bearer` prefix is stripped.
- When you edit the surface through the API, resend each TP's `id`. A `PUT` that omits both `id` and `source_auth` drops the stored `source_auth`.
- `credential_policy.target_https` treats `fabric://` as not https. In `enforce` mode the gateway withholds the Target credential on that leg. Check this setting with your gateway operator.
- On an Active/Standby or rolling upgrade, upgrade every node before saving TP `source_auth`. Older releases refuse the whole surface.

**Check:** the save succeeds without a `Warning` header. Copy the Transit Point URL from the Surface Builder.

### 5.4 Add a Transit Point policy

Restrict the TP to the CPS key and to trusted targets. Create the policy under **Policies**, then select it on the TP.

```rego
package surface.policy

default allow := false

cps_caller if {
  input.transit.client.verification == "source_auth"
  input.source_auth.method == "api_key"
  input.source_auth.key_name == "<cps-key-id>"
}

target_trusted if {
  every r in input.trust_check_results.target { r.ok }
}

allow if {
  cps_caller
  target_trusted
}

deny_reason := "Caller is not allowed on this Transit Point" if {
  not cps_caller
}

deny_reason := "Target failed Trust Registry verification" if {
  cps_caller
  not target_trusted
}
```

Notes:

- `input.source_auth.method` is `api_key` for both API key options. `key_name` is the key id (`atgk_...`) for API Key Provider, and the `secret_id` for a secret-store key.
- The `deny_reason` text is returned to the caller. Keep it fixed. Never build it from `input`.
- The TP policy also runs on agent card reads. The rules above allow them because the card read carries the CPS key.
- Gateway and surface policies also run on TP calls. Scope inbound-only rules by checking that `input.transit` is absent.

### 5.5 Connect Copilot Studio to the Transit Point

1. Open the CPS agent and go to **Agent → Add agent → Connect to an external agent → Agent2Agent**.
2. Enter the Transit Point URL from 5.3.
3. Set authentication to API key, with header `X-API-Key` and the key from 5.2. <!-- TODO verify: exact Copilot Studio labels for API key authentication on an Agent2Agent connection, and whether the header name can be set -->
4. Provide a name and description, then save.
5. Go to **Settings → Connection settings** and click **Connect** for the new agent.

**Check:** the connection status is connected.

### 5.6 Test egress

First test the TP without CPS. The card read needs the key:

```bash
curl -s "<TRANSIT_POINT_URL>/.well-known/agent-card.json" -H "X-API-Key: <CPS_KEY>"
```

- Without the key, the TP answers `401 Caller credential missing or invalid`.
- The card is the destination's own card, with endpoint URLs rewritten to the gateway. The TP does not convert A2A versions.

Then send a message from a CPS test chat that should go to the external agent, for example `test connection with <external agent name>`.

**Check (egress done):**

- The TP audit log shows the caller authenticated, the Trust Check passed and the policy allowed the request.
- The destination's audit log shows the request.
- A call without the key is refused with `401`. The refusal is recorded as an `auth_failed` audit event.

Note on A2A versions: the TP forwards requests as CPS sends them. If the destination is another CPS agent behind a new A2A proxy surface, that surface accepts A2A 1.0 only. <!-- TODO verify: which A2A version and method CPS sends on an Agent2Agent connection, and whether a CPS-to-CPS chain through a 1.0-only proxy surface works without changes -->

### 5.7 Alternative: JWT caller authentication

Use a JWT when your organisation prefers Entra tokens to static keys. Configure the CPS Agent2Agent connection with OAuth 2.0, so CPS sends `Authorization: Bearer <token>` to the TP.

1. **Entra:** register an app that represents the TP as an API, with its own Application ID URI (for example `api://<tp-app>`). Set `requestedAccessTokenVersion: 2` in its manifest, so tokens carry the v2 issuer. Register a client app for the CPS connection and grant it access to the TP API. <!-- TODO verify: exact Entra scope or app role setup that the CPS OAuth 2.0 Manual connection uses (delegated scope vs application permission) -->
2. **Gateway JWT strategy:** go to **Credentials → JWT Verification → Add strategy**. Set **Expected issuer** to the exact `iss` of the token. For v2 tokens this is `https://login.microsoftonline.com/<tenant-id>/v2.0`. Set **JWKS URI** to `https://login.microsoftonline.com/<tenant-id>/discovery/v2.0/keys`. See [JWT Strategy Guide](../feature-guide/jwt-strategy-guide.md).
3. **TP caller authentication:**

   ```json
   "source_auth": {
     "type": "jwt_bearer",
     "jwt_verification_strategy_id": "<entra-strategy-id>",
     "audiences": ["api://<tp-app>"]
   },
   "managed_identity": { "type": "from_jwt_claim", "claim": "oid", "namespace_claims": ["iss"] }
   ```

   - Give the TP its own audience. If the TP accepts an audience the Access Point also accepts, AP callers can call the TP directly. The save then returns a `Warning` header.
   - `audiences` must list at least one value. `forward_header` must stay `false`.
   - Accepted algorithms are RS256, RS384, RS512, ES256, ES384 and EdDSA. `exp` is required.
4. **CPS connection:** set **Authentication → OAuth 2.0 → Manual** and enter the client app details from step 1.
5. **TP policy:** pin the TP to the CPS client app instead of a key:

   ```rego
   cps_caller if {
     input.transit.client.verification == "source_auth"
     input.source_auth.method == "jwt_bearer"
     input.source_auth.claims.azp == "<cps-client-app-id>"
   }
   ```

   v2 tokens name the client app in `azp`. v1 tokens use `appid`.

With JWT caller authentication you can also turn on Workload Binding with `caller_source: authorization_bearer_jwt`. The TP then binds the verified token's claims to the call. With an API key, Workload Binding binds no claims.

**Check:** a request without a token, with an expired token or with the AP's audience is refused with `401`.

## Troubleshooting

| Symptom                                                  | Likely cause                                                                     | Check or fix                                                                                                                      |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `401` at the Access Point                                | Missing or wrong API key, or wrong header name                                   | Use the header your caller authentication reads. Check the key is Active.                                                         |
| JSON-RPC `-32009`                                        | No `A2A-Version: 1.0` header, so the request was read as 0.3                     | Send `A2A-Version: 1.0` and use `SendMessage`.                                                                                    |
| JSON-RPC `-32601 Unsupported A2A method`                 | Streaming, task or extended-card method sent to the proxy                        | Use `SendMessage` only.                                                                                                           |
| JSON-RPC `-32602`                                        | No `params.message`, or no text part                                             | Send one message with at least one text part.                                                                                     |
| JSON-RPC `-32020` (target unavailable)                   | Proxy disabled, Direct Line refused the secret, or base URL host not allowed     | Check the proxy is active, the Direct Line secret is current, and the base URL is a Direct Line host.                              |
| JSON-RPC `-32021` (target timeout)                       | CPS did not reply within the proxy timeout                                       | Raise the proxy timeout (maximum 120 s) or simplify the CPS topic.                                                                |
| `400 A2A proxy secret is not accessible`                 | The Direct Line secret is in another tenant                                      | Create the secret in the proxy's tenant.                                                                                          |
| Warning `Withholding the A2A proxy backend credential`   | `credential_policy.target_source_auth` is `enforce` and the AP checks no caller  | Add caller authentication to the Access Point.                                                                                    |
| `403 response_policy_denied` (v1.0.11+)                  | A surface response policy now runs on A2A proxy answers                          | Review the surface's response policy.                                                                                             |
| `401 Caller credential missing or invalid` at the TP     | CPS sent no key or token, or the wrong one                                       | Check the CPS connection's authentication and header name. Test with curl as in 5.6.                                              |
| CPS cannot validate the external agent                   | CPS read the TP card without the credential                                      | Confirm the card loads with curl and the credential (5.6). <!-- TODO verify: whether CPS sends the configured credential when it fetches the agent card --> |
| `403 Request blocked by surface policy: ...` at the TP   | TP policy denied the caller or the target                                        | Read the `deny_reason`. Check the key id or `azp` in the policy and the Trust Registry entry for the target.                      |
| `503` at the TP                                          | The secret, JWT strategy or JWKS could not be loaded, or the stored TP is invalid | Check the strategy and JWKS URI. Re-save the surface.                                                                             |
| `500 target_auth_rejected`                               | The destination refused the TP's Target authentication                           | Update the partner's key in your secret store.                                                                                    |
| `500 target_auth_misconfigured`                          | `credential_policy.target_https` is `enforce` and the target is `fabric://` or http | Ask your gateway operator about `credential_policy`.                                                                          |
| Reply arrives all at once or not at all for long answers | No streaming; a TP buffers streams                                               | Expected. Keep replies short enough for the timeout.                                                                              |
| Gateway does not start on Azure Files (SMB)              | Storage without hard links (before v1.0.9)                                       | Upgrade to v1.0.9 or later. Mount SMB with `file_mode=0600` and `dir_mode=0700`.                                                  |

## Version notes

Issues seen in a multi-organisation evaluation, and the release that changed each. See the gateway release notes for details.

| Release | Change                                                                                                                                     | What to do                                                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| v1.0.0  | New A2A proxy surfaces accept A2A 1.0 only. `SendMessage` gets 1.0 replies and `message/send` gets 0.3 replies.                            | Callers send `A2A-Version: 1.0`. Surfaces created earlier keep 0.3 and 1.0.                   |
| v1.0.4  | TP caller authentication (`source_auth`). A TP with no transit token and no caller authentication is refused unless marked open.          | Use `source_auth` for CPS egress.                                                              |
| v1.0.5  | A tenant A2A proxy must use a Direct Line secret from its own tenant.                                                                      | Create the secret in the proxy's tenant.                                                       |
| v1.0.6  | A `fabric://` TP can use caller authentication and a Trust Check together. Before, the Trust Check could not read the target card.         | Upgrade if you use both.                                                                       |
| v1.0.7  | `credential_policy.target_https` and `target_source_auth` (`warn` by default, or `enforce`).                                               | Check how your operator sets them.                                                             |
| v1.0.9  | The gateway starts on storage without hard links, such as Azure Files (SMB).                                                               | Upgrade. Before this, pre-seeding the transit token key file was the workaround.              |
| v1.0.10 | Policy editor templates, including "require an authenticated caller" and "allow by JWT claim or role".                                    | Start TP policies from a template.                                                             |
| v1.0.11 | A TP with `from_api_key` or `from_jwt_claim` identity takes the sender DID from the credential the caller presented, not from the request body. Surface response policies run on A2A proxy answers. | Use these identity modes on the TP. Review response policies before upgrading. |

<!-- TODO verify: fix versions for two earlier issues from the evaluation (a CPS card advertising the HTTP+JSON binding, and an A2A 1.0 request getting a 0.3 reply). Both predate the v1.0.0 changelog. -->

## Automating many agents

Each CPS agent needs a Direct Line secret, an A2A proxy, a surface and, for egress, a Transit Point key. The gateway side can be scripted with the [`fabric` CLI](https://github.com/affinidi-ai/affinidi-trust-fabric-cli). The Copilot Studio side (Direct Line secret, Agent2Agent connection, Entra app registrations) stays a manual checklist unless Microsoft offers an API for it.

The `fabric` CLI is under active development. Commands and output may change between minor releases, so pin the CLI version in scripts.

### Sign in

```sh
fabric agent-gateway login --host https://<gateway-host>          # browser sign-in
fabric agent-gateway login --host https://<gateway-host> --pat    # personal access token, for CI
fabric agent-gateway whoami
```

On a server without a desktop credential store, skip `login` and set `FABRIC_HOST` and `FABRIC_TOKEN` for each command.

### Onboard one CPS agent

The steps below repeat per agent. Values in `<...>` come from [Before you start](#before-you-start).

**1. Store the Direct Line secret.** Read the value from standard input, so it stays out of shell history:

```sh
fabric agent-gateway secrets create --name "CPS <agent> Direct Line" \
  --secret-id cps-<agent>-direct-line --type ApiKey --value-stdin < direct-line-secret.txt
```

**2. Create the A2A proxy.** `secret_id` is the secret's `--secret-id` from step 1.

```json
{
  "name": "cps-<agent>-proxy",
  "backend": {
    "kind": "copilot_direct_line",
    "secret_id": "cps-<agent>-direct-line",
    "credential_mode": "secret",
    "timeout_secs": 30
  },
  "agent_card": { "name": "<agent display name>", "description": "<what the agent does>" }
}
```

```sh
PROXY_ID=$(fabric agent-gateway a2a-proxies create --file proxy.json --output json | jq -r .id)
```

To use the Entra agent identity, add `"agent_identity": {"type": "entra_agent", "entra_agent_id": "<id>", "client_tenant_id": "<tenant>"}`.

**3. Create the surface** with the proxy as its target:

```sh
SURFACE_ID=$(fabric agent-gateway surfaces create --name "CPS <agent>" \
  --listen-address <listen-address> --route /agents/cps/<agent> \
  --protocol a2a --target-endpoint "a2a-proxy://${PROXY_ID}" \
  --output json | jq -r .surface_id)
```
**4. Require an API key on the Access Point**, then issue one for each caller:

```sh
fabric agent-gateway surfaces update "$SURFACE_ID" \
  --set access_point.caller_authentication.methods='[{"type":"api_key_provider","extraction":{"source":"http_header","field":"Authorization"},"agent_id":"'"$SURFACE_ID"'"}]' \
  --dry-run
# Check the output, then run the same command without --dry-run.

fabric agent-gateway api-keys create "$SURFACE_ID" --client-id <caller-name>
```

`api-keys create` prints the key once. Capture it as it is printed.

**5. Egress only: add the Transit Point.** `add-transit-point` takes only an alias and an endpoint. A Transit Point for CPS also needs caller authentication, so add it as JSON. Write `transit-point.json` as in [5.3](#53-add-the-transit-point-to-the-surface), with `agent_id` set to `$SURFACE_ID`:

```sh
fabric agent-gateway surfaces update "$SURFACE_ID" --add transit.points="$(jq -c . transit-point.json)" --dry-run
fabric agent-gateway surfaces update "$SURFACE_ID" --add transit.points="$(jq -c . transit-point.json)"
```

**6. Egress only: issue the CPS key, then create and attach the Transit Point policy.**

```sh
CPS_KEY=$(fabric agent-gateway api-keys create "$SURFACE_ID" --client-id cps-<agent>-egress)
fabric agent-gateway api-keys list --agent-id "$SURFACE_ID"     # note the KEY ID for the policy

fabric agent-gateway policies create --id cps-<agent>-egress --name "CPS <agent> egress" \
  --policy-file transit-policy.rego
fabric agent-gateway surfaces add-feature "$SURFACE_ID" policy --transit-point to-partner \
  --policy-id cps-<agent>-egress
```

`transit-policy.rego` is the policy from [5.4](#54-add-a-transit-point-policy), with the CPS key id in place of `<cps-key-id>`.

**7. JWT instead of an API key:** create the Entra strategy once and reference its id in the Transit Point's `source_auth`:

```json
{
  "name": "Microsoft Entra <tenant>",
  "expected_issuer": "https://login.microsoftonline.com/<tenant-id>/v2.0",
  "jwks_source": { "type": "remote", "jwks_uri": "https://login.microsoftonline.com/<tenant-id>/discovery/v2.0/keys" }
}
```

```sh
fabric agent-gateway jwt-verification-strategies create --file entra-strategy.json
```

**8. Check the result:**

```sh
fabric agent-gateway surfaces get "$SURFACE_ID" --output json
fabric agent-gateway surfaces features "$SURFACE_ID"
```

Then run the curl checks in [Part 3](#part-3-test-ingress-with-curl) and [5.6](#56-test-egress).

### Things to know when scripting

- `surfaces update --add` and `add-transit-point` read the surface and send the whole Transit Point list back. A change someone else makes in between is overwritten. Run one script per surface at a time.
- `surfaces update --file` replaces the whole surface. Prefer `--set` and `--add` for small changes, and preview them with `--dry-run`.
- `secrets delete`, `surfaces delete` and `policies delete` run without a confirmation prompt.
- Endpoints with no dedicated command can be called with `fabric agent-gateway api`.

### Let a coding agent do it

The [Agent Gateway skill](https://github.com/affinidi-ai/agent-gateway-skills) lets a coding agent, such as Claude Code or GitHub Copilot CLI, run these `fabric` commands for you. Give it the inputs table for each CPS agent, and review each `--dry-run` before it saves. Check your organisation's rules on installing plugins first.

## Security checklist

- [ ] The Direct Line secret is stored as a Gateway Secret, never in config files or browser code. Rotation uses Secret 1 and Secret 2.
- [ ] The Access Point requires caller authentication.
- [ ] The Transit Point has `require_transit_token: false` **and** `source_auth`. It is never open (`allow_unauthenticated_callers`).
- [ ] The TP policy pins the CPS key id or Entra client app, and requires a passing target Trust Check.
- [ ] A JWT TP has its own audience, not the Access Point's.
- [ ] The gateway runs v1.0.11 or later, so the sender DID comes from the authenticated credential.
- [ ] Policies set a fixed `deny_reason`. Audit is on, and `auth_failed` events are watched.
- [ ] An internet-facing TP sits behind a load balancer or firewall that limits failed attempts.
- [ ] Entra app registrations grant only the scope the TP needs.

## Going further

| Question                                         | If yes                                                                              | Where                                                                                                                  |
| ------------------------------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Will the CPS agent only answer requests?         | Parts 1–4 are enough.                                                               | This guide                                                                                                             |
| Does the CPS agent call other agents?            | Add a Transit Point with caller authentication.                                     | [Part 5](#part-5-egress-through-a-transit-point)                                                                       |
| Do calls cross organisations?                    | Add a Fabric connection and a Trust Registry.                                       | [Cross-Org Secure Agent Communication (Copilot Studio)](../use-cases/copilot-studio-agent-communication/README.md)     |
| Do you need user-level policy?                   | CPS cannot pass the user. Use a pro-code agent for that hop.                        | [Workload Binding Guide](../feature-guide/workload-binding-guide.md)                                                   |
| Do you need monitoring or metrics export?        | Turn on audit and scrape Prometheus metrics.                                        | [Gateway Prometheus integration](../gateway-prometheus-integration/)                                                   |
| Many CPS agents?                                 | Script the gateway side with the `fabric` CLI.                                      | [Automating many agents](#automating-many-agents)                                                                      |
