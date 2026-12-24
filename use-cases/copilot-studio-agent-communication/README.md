# Cross-Org Secure Agent Communication (Copilot Studio)

A hands-on guide that demonstrates secure, cross-organization agent-to-agent (A2A) communication between two **Microsoft Copilot Studio** agents using the [Affinidi Trust Gateway](https://docs.affinidi.com/products/affinidi-trust-fabric/agent-gateway/).

You will configure two independent organizations — **Org A (Thatcher Corp)** and **Org B (Dexter Labs)** — each with a Copilot Studio agent exposed through a Gateway A2A Proxy, and secure the communication channel between them with policy and trust.

> **Start with the onboarding guide.** Prerequisites, supported features, limitations, Transit Point caller authentication and troubleshooting for one CPS agent are in the [Copilot Studio onboarding guide](../../copilot-studio/README.md). This guide applies that pattern to two organisations.

> **Low-code variant:** This guide mirrors the [high-code secure-agent-communication lab](../secure-agent-communication/README.md) but replaces custom Python agents with Copilot Studio agents and eliminates the portal — testing happens via curl and CPS test chat. The gateway concepts (Fabric Connection, Trust Registry, Policy, API key auth, and Surfaces) are identical.

---

## Table of Contents

- [What You Will Build](#what-you-will-build)
- [Why an A2A Proxy Is Needed](#why-an-a2a-proxy-is-needed)
- [Prerequisites](#prerequisites)
- [Repository Structure](#repository-structure)
- [Part 1 — Copilot Studio Setup](#part-1--copilot-studio-setup)
- [Part 2 — Gateway Setup](#part-2--gateway-setup)
- [Part 3 — Test and Validate](#part-3--test-and-validate)
- [Comparison: High-Code vs Low-Code (CPS)](#comparison-high-code-vs-low-code-cps)
- [Limitations](#limitations)
- [Troubleshooting](#troubleshooting)

---

## What You Will Build

```
Org A (Thatcher Corp)                              Org B (Dexter Labs)
┌──────────────────────┐                          ┌──────────────────────┐
│  Copilot Studio      │                          │  Copilot Studio      │
│  Thatcher Agent      │                          │  Dexter Agent        │
└──────────┬───────────┘                          └──────────┬───────────┘
           │ Direct Line                                     │ Direct Line
           ▼                                                 ▼
┌──────────────────────┐                          ┌──────────────────────┐
│  Thatcher A2A Proxy  │                          │  Dexter A2A Proxy    │
│  (Gateway)           │                          │  (Gateway)           │
└──────────┬───────────┘                          └──────────┬───────────┘
           │                                                 │
           ▼                                                 ▼
┌──────────────────────┐  Fabric Connection       ┌──────────────────────┐
│  Thatcher Gateway    │◄────────────────────────►│  Dexter Gateway      │
│  AP ─► MA ─► TP     │                          │  AP ─► MA ─► TP     │
└──────────────────────┘                          └──────────────────────┘
```

Each CPS agent has one surface. The surface exposes an **Access Point** (inbound) and a **Transit Point** (outbound). The A2A Proxy bridges the standard A2A protocol to Copilot Studio's Direct Line API.

---

## Why an A2A Proxy Is Needed

Copilot Studio agents do not natively expose an A2A endpoint. They use the **Direct Line** protocol for communication. The Gateway **A2A Proxy** component translates between:

| From                          | To                                  |
| ----------------------------- | ----------------------------------- |
| A2A message (JSON over HTTPS) | Direct Line conversation + activity |
| Direct Line response activity | A2A response message                |

This lets CPS agents participate in the standard A2A ecosystem without any custom code.

---

## Prerequisites

- **Microsoft Copilot Studio** access to create and publish agents (both orgs)
- **Affinidi Developer Portal** account — [portal.affinidi.com](https://portal.affinidi.com/)
- Admin access to two Affinidi Gateways (one per org)
- A terminal with `curl`
- API keys for protected surface access
- Agent Gateway v1.0.11 or later on both sides (recommended; see [Version notes](../../copilot-studio/README.md#version-notes))

---

## Repository Structure

```
copilot-studio-agent-communication/
├── README.md                        # This guide
├── gateway-config/                  # Reference surface configuration JSONs
│   ├── Thatcher-surface.json        # Thatcher surface configuration (export)
│   ├── Dexter-surface.json          # Dexter surface configuration (export)
│   ├── Thatcher_surface_details.md  # Thatcher surface component details
│   └── policies/
│       ├── inbound-trust-check.rego # Inbound Trust Check policy
│       └── transit-outbound.rego    # Transit outbound policy
└── docs/
  └── images/                      # Screenshots for this guide
```

---

## Part 1 — Copilot Studio Setup

You will create two Copilot Studio agents and obtain their Direct Line secrets.

### Step 1.1 — Create Thatcher Agent (Org A)

1. Sign in to [Copilot Studio](https://copilotstudio.microsoft.com)
2. On Home, describe your agent (e.g. "You are Thatcher Corp's helper agent") and create it
3. Wait until the agent Overview page is ready
4. _(Optional)_ Update instructions to something descriptive for the lab

Reference: [Copilot Studio — Get Started](https://learn.microsoft.com/en-us/microsoft-copilot-studio/fundamentals-get-started)

### Step 1.2 — Create Dexter Agent (Org B)

Repeat the same process for the Dexter Labs agent. If using a separate tenant, sign in with that tenant's credentials.

### Step 1.3 — Enable Direct Line Security

For **each** agent:

1. Open your agent in Copilot Studio
2. Go to **Settings → Security → Web channel security**
3. Turn on **Require secured access**
4. Copy **Secret 1** (or Secret 2) — you will store this in the Gateway
   ![Direct Line secret in Copilot Studio](./docs/images/copilot-studio-security-direct-line-secret.png)
5. Keep the authentication option under **Security** set to **Authenticate with Microsoft**.
   ![Authenticate with Microsoft in Copilot Studio](./docs/images/copilot-studio-security-authenticate-with-microsoft.png)
6. Optional: copy **Entra Agent ID** and **Client Tenant ID** from the agent metadata on the same settings page. You need them only if the A2A proxy identity type is **Entra agent**.
   ![Agent metadata in Copilot Studio security settings](./docs/images/copilot-studio-security-agent-metadata.png)

> Propagation can take up to 2 hours. For quick testing, you can temporarily disable secured access.

Reference: [Configure Web Security](https://learn.microsoft.com/en-us/microsoft-copilot-studio/configure-web-security)

**✅ Checkpoint:** You have two CPS agents and two Direct Line secrets.

---

## Part 2 — Gateway Setup

This part configures both gateways with the full governance stack: Fabric Connection, Trust Registry, Policies, API key auth, A2A Proxies, and Surfaces.

> To script the secrets, A2A proxies, surfaces, Transit Points, API keys and policies with the `fabric` CLI instead of the dashboard, see [Automating many agents](../../copilot-studio/README.md#automating-many-agents).

### Step 2.1 — Setup Gateways and Fabric Connection

→ Follow [fabric-readme.md](../../feature-guide/fabric-readme.md)

You will create:

- A Mediator for DIDComm communication
- A gateway for **Org A (Thatcher Corp)**
- A gateway for **Org B (Dexter Labs)**
- A Fabric Connection between them using the mediator

Enable VP audit on each gateway from **Settings -> Security**.

![Gateway VP audit setting](./docs/images/gateway-security-enable-vp-audit.png)

No feature flag is needed for A2A proxies. Earlier versions of this guide asked for a `copilot_integration` flag; current releases do not have it.

### Step 2.2 — Setup Trust Registry

→ Follow [trust-registry-guide.md](../../feature-guide/trust-registry-guide.md)

On **each** gateway:

- Add an **Issuer** (your own org's DID) — used to sign VPs
- Add an **Authority** (the peer org's issuer DID) — what you trust from the other gateway

> Note: You can use one Trust Registry for both gateways or maintain separate Trust Registries for each side. If you use separate Trust Registries, additional trust configuration is required.

### Step 2.3 — Create Policies

→ Follow [policy-guide.md](../../feature-guide/policy-guide.md)

Create two policies per gateway:

#### Inbound Access Point policy (Trust Check enforced)

```rego
package surface.policy

default allow := false

allow if {
  trust_registry_authorized
}

trust_registry_authorized if {
  every r in input.trust_check_results.caller { r.ok }
}

deny_reason := "Caller failed Trust Registry verification" if {
  not trust_registry_authorized
}
```

#### Transit Point outbound policy

The Transit Point must check both the caller and the target. Copilot Studio cannot forward a transit token, so the Transit Point authenticates the CPS agent by API key (Step 2.5) and this policy pins it to that key.

```rego
package surface.policy

default allow := false

cps_caller if {
  input.transit.client.verification == "source_auth"
  input.source_auth.method == "api_key"
  input.source_auth.key_name == "<cps-key-id>"
}

trust_registry_authorized if {
  every r in input.trust_check_results.target { r.ok }
}

allow if {
  cps_caller
  trust_registry_authorized
}

deny_reason := "Caller is not allowed on this Transit Point" if {
  not cps_caller
}

deny_reason := "Target failed Trust Registry verification" if {
  cps_caller
  not trust_registry_authorized
}
```

`<cps-key-id>` is the id (`atgk_...`) of the API key issued to the local CPS agent in Step 2.4. For a JWT instead of an API key, see [Alternative: JWT caller authentication](../../copilot-studio/README.md#57-alternative-jwt-caller-authentication).

The repository copy in `gateway-config/policies/transit-outbound.rego` checks the target only. Add the caller rule above before using it.

### Step 2.4 — Create Secrets and A2A Proxies

This is the CPS-specific step that replaces the custom agent deployment in the high-code lab.

#### Create Secrets

→ Follow [general-secret.md](../../feature-guide/general-secret.md)

On **each** gateway, create two secrets:

| Secret                        | Purpose                                                     |
| ----------------------------- | ----------------------------------------------------------- |
| `thatcher-direct-line-secret` | Direct Line secret for Thatcher's CPS agent                 |
| `dexter-access-point-api-key` | API key for Dexter's Access Point (exchanged between teams) |

_(Mirror for the other gateway.)_

#### Create A2A Proxies

On **each** gateway, create one A2A proxy:

1. Go to **Proxies → Create A2A Proxy**
2. Set the name (e.g. `thatcher-cps-proxy`)
3. On the **Backend** tab, select:
   - **Backend kind:** `copilot_direct_line`
   - **Secret:** the local Direct Line secret (from Step 1.3)
   - **Base URL:** `https://directline.botframework.com/v3/directline`
4. Optional: in **Agent card**, set the identity type to **Entra agent** and enter the values copied in Step 1.3:
   - Entra Agent ID
   - Client Tenant ID

![A2A proxy agent card fields](./docs/images/a2a-proxy-agent-card-fields.png)

5. Click **Create**.

Repeat on the other gateway for the other agent.

#### Create Access Point API Keys

→ Follow [surface-api-key.md](../../feature-guide/surface-api-key.md)

> You may need to return to this step after creating the surfaces in Step 2.5.

For each surface, create two API keys:

1. **Access Point key** for the peer organisation. Exchange it securely between teams. The peer stores it in their secrets and uses it as the Transit Point's Target authentication.
2. **Transit Point key** for your own CPS agent. Name it, for example, `cps-thatcher-egress`. Note its key id (`atgk_...`) for the Transit Point policy in Step 2.3. You enter the key value in Copilot Studio in Step 2.6.

**✅ Checkpoint:** Each gateway has a Direct Line secret, an A2A proxy, a Transit Point key for its CPS agent, and the peer's Access Point key in its secrets.

### Step 2.5 — Create A2A Surfaces

Create **1 surface per gateway** (2 total). Each surface has an Access Point for inbound calls and a Transit Point for outbound calls.

#### Thatcher Gateway Surfaces

| Surface Name | Config JSON                            | Purpose                                                             |
| ------------ | -------------------------------------- | ------------------------------------------------------------------- |
| `Thatcher`   | `gateway-config/Thatcher-surface.json` | Primary surface — Access Point for callers, Transit Point to Dexter |

#### Dexter Gateway Surfaces

| Surface Name | Config JSON                          | Purpose                                                               |
| ------------ | ------------------------------------ | --------------------------------------------------------------------- |
| `Dexter`     | `gateway-config/Dexter-surface.json` | Primary surface — Access Point for callers, Transit Point to Thatcher |

#### How to Create a Surface

1. Click **Surfaces → Add Surface**
2. Select **A2A Surface Starter Template**
3. Select **Managed Agent**, then set the target to the local A2A Proxy created in Step 2.4. Press `Ctrl+S` or `Cmd+S` to save the surface.
4. Open the **Config** section and paste the JSON template.
5. Open the **Surface** section to verify the visual layout. If needed, change the name slightly to force a refresh.
6. Update element settings:
   - **Surface area:** Select Issuer

- **Access point:** Select the listener from the dropdown if it is not already set.
- **Managed Agent:** Set target to the local A2A Proxy created in Step 2.4
- **Endpoint type:** Via A2A proxy -> select your proxy
- **Transit Point:** Select the remote gateway and remote surface using the remote gateway name and remote surface dropdowns.
- **Caller auth (Access Point):** Require the API key created above.
- **Transit Point caller auth:** Turn **Require transit token** off. Under **Who can call this Transit Point**, select API Key Provider with header `X-API-Key`. Set the Transit Point identity to **From API Key**. See [Part 5 of the onboarding guide](../../copilot-studio/README.md#53-add-the-transit-point-to-the-surface).
- **Target auth:** Configure the Transit Point to use the secret created for the other gateway's surface access point.
- **Policy:** Select the inbound/transit policies created in Step 2.3
- **Trust Check:** Select Trust Registry, then set the Authority ID and Entity ID

7. Save the surface

After creating the surfaces, note:

- **Access Point URL** for each primary surface
- **Transit Point outbound path** for cross-org routing

> The JSON files in `gateway-config/` were exported before Transit Point caller authentication was added to this guide. Their Transit Points have no `source_auth`, and take identity from the `x-ms-*` request headers (`from_payload`), which any caller can set. Gateway v1.0.4 and later refuse to save such a Transit Point unless it is marked open. Add caller authentication as described above. <!-- TODO: re-export both surfaces after adding Transit Point source_auth -->

**✅ Checkpoint:** 2 surfaces created (1 per gateway), all active.

### Step 2.6 — Configure Copilot Studio Agent-to-Agent Connection

Before testing, establish the connection between the agents in Copilot Studio.

> This guide validates a one-way connection from Thatcher to Dexter. You can extend the same pattern for two-way communication.

Confirm the following before connecting the agents:

1. Both Copilot Studio agents are created.
2. Both A2A proxies are created.
3. Agent instructions are updated:

- **Thatcher:** `You are Thatcher. You provide information to other agents. You always respond with your name.`
- **Dexter:** `You are Dexter. You always respond with your name.`

4. The Transit Point agent card URL is reachable with the Transit Point key, for example:

```bash
curl -s "https://<gateway-domain>/outbound/agents/transitpoint/to-dexter/.well-known/agent-card.json" \
  -H "X-API-Key: <thatcher-transit-point-key>"
```

Without the key, the Transit Point answers `401`.

5. Thatcher authentication is set to **Authenticate with Microsoft**.
6. Dexter authentication is set to **No authentication** or **Authenticate manually**.

![Copilot Studio no authentication option](./docs/images/copilot-studio-auth-no-authentication.png)
![Copilot Studio authenticate manually option](./docs/images/copilot-studio-auth-authenticate-manually.png)

#### Add Dexter to Thatcher

1. Open the Thatcher Copilot Studio agent.
2. Go to **Agent -> Add agent -> Connect to an external agent -> Agent2Agent**.

![Add external agent in Copilot Studio](./docs/images/copilot-studio-add-external-agent.png)

3. Add the URL of **Thatcher's own** Transit Point (the one that routes to Dexter). Check the agent card with curl first, as above.
4. If Copilot Studio shows a validation error but the card loads with curl and the key, continue. <!-- TODO verify: whether CPS sends the configured credential when it fetches the agent card -->
5. Provide a name and description.
6. Set authentication to API key, header `X-API-Key`, with the Thatcher Transit Point key from Step 2.4. <!-- TODO verify: exact Copilot Studio labels for API key authentication on an Agent2Agent connection -->

To use an Entra token instead, set **Authentication -> OAuth 2.0 -> Manual** and configure the Transit Point for JWT Bearer, as in [Alternative: JWT caller authentication](../../copilot-studio/README.md#57-alternative-jwt-caller-authentication).

![Manual OAuth configuration for external agent](./docs/images/copilot-studio-agent-connection-oauth-manual.png)

7. After the connection is created, verify it appears correctly.

![External agent connection created](./docs/images/copilot-studio-agent-connection-created.png)

8. Go to **Thatcher -> Settings -> Connection settings** and click **Connect** for the newly added Dexter agent.

![Connection settings connect button](./docs/images/copilot-studio-connection-settings-connect.png)

9. Verify the connection status.

![External agent connection verified](./docs/images/copilot-studio-connection-verified.png)

10. Open a new test chat panel and test the connection with a prompt such as `test connection with dexter agent`.

## Part 3 — Test and Validate

### Step 3.1 — Basic Connectivity (Test Session)

1. Go to the Thatcher agent in Copilot Studio and start a new test session.
2. Type any message that should be sent to the Dexter agent.

![Test session with connection request](./docs/images/copilot-studio-test-session-request.png)

Check the Thatcher gateway audit log. Thatcher uses its own Transit Point to connect to Dexter's Access Point.

You should see successful trust-check and policy evaluation results.

![Trust check and policy filtering passed](./docs/images/gateway-audit-trust-check-passed.png)

On the Dexter gateway side, the audit log should also show the activity.

![Dexter gateway-side audit view](./docs/images/gateway-dexter-audit-view.png)

> Whether cross-org forwarding works depends on your CPS agent's instructions and topic routing. Configure one agent's topic to recognize forwarding intent and invoke the peer via the Transit Point path.

### Step 3.2 — Governance Validation

On each gateway, confirm:

| Check                            | Where                              |
| -------------------------------- | ---------------------------------- |
| Transit Point caller auth        | Audit log: caller admitted, or `auth_failed` |
| Trust Check results (allow/deny) | Surface → Monitoring / Logs        |
| Policy decisions with reasons    | Surface → Monitoring / Logs        |
| A2A Proxy activity               | Proxy → Logs                       |
| Fabric connection healthy        | Connections → Gateways → Heartbeat |

### Step 3.3 — Access Point with curl

The CPS test chat does not pass through your own Access Point. To test inbound governance, call each Access Point with the peer's API key:

```bash
curl -s -X POST "<ACCESS_POINT_URL>" \
  -H "Content-Type: application/json" \
  -H "A2A-Version: 1.0" \
  -H "Authorization: <ACCESS_POINT_API_KEY>" \
  -d '{"jsonrpc":"2.0","id":"1","method":"SendMessage","params":{"message":{"messageId":"m1","role":"ROLE_USER","parts":[{"text":"Hello"}]}}}'
```

The path is Access Point → A2A Proxy → Direct Line → CPS agent.

**✅ Done criteria:**

- Both Access Points return agent responses
- Cross-org messages route through Fabric and return successfully
- Trust Check and Policy decisions are visible in gateway logs

---

## Comparison: High-Code vs Low-Code (CPS)

| Aspect           | High-Code Lab                                 | This Guide (CPS)                                 |
| ---------------- | --------------------------------------------- | ------------------------------------------------ |
| Agent runtime    | Custom Python A2A agent                       | Copilot Studio (no code)                         |
| A2A support      | Native — agent speaks A2A directly            | Via Gateway **A2A Proxy** (CPS uses Direct Line) |
| Portal           | Custom Next.js portal with Entra login        | No portal — curl + CPS test chat                 |
| Phase structure  | Phase 1 (no gateway) → Phase 2 (with gateway) | Single walkthrough (gateway from start)          |
| Gateway features | Identical                                     | Identical                                        |
| Code to write    | Agent code + portal code + env config         | Zero code — config only                          |
| Deployment       | Deploy agents publicly (ngrok / Cloud Run)    | CPS is cloud-hosted; only gateway config needed  |

---

## Limitations

The full list, with recommended approaches, is in the [onboarding guide](../../copilot-studio/README.md#known-limitations). The ones that shape this lab:

- Copilot Studio cannot forward the gateway transit token. Each Transit Point uses caller authentication (API key or JWT) instead.
- Copilot Studio does not pass the end user's token, so policies apply to the agent, not the user.
- The A2A proxy has no streaming and no task methods, and starts a new Direct Line conversation for each request.
- New A2A proxy surfaces accept A2A 1.0 only. <!-- TODO verify: which A2A version CPS sends on an Agent2Agent connection, and whether Thatcher-to-Dexter works through Dexter's 1.0-only proxy surface without changes -->

---

## Troubleshooting

| Problem                    | Cause                                                            | Fix                                                  |
| -------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------- |
| 401/403 at Access Point    | Incorrect API key or missing auth header                         | Check `Authorization` header format and key value    |
| Trust Check denial         | Registry disconnected, wrong authority, or caller not recognized | Verify Trust Registry connection and authority DIDs  |
| Transit forwarding failure | Wrong `fabric://` target or inactive gateway connection          | Confirm gateway connection heartbeat and surface IDs |
| A2A Proxy returns 5xx      | Invalid Direct Line secret or CPS agent not published            | Verify secret and check agent is published in CPS    |
| Empty response from proxy  | CPS agent doesn't understand the message                         | Check agent topics/instructions in CPS               |
| Timeout                    | Fabric connection down or target surface inactive                | Check Connections → Gateways heartbeat status        |
| 401 at the Transit Point   | CPS sent no Transit Point key, or the wrong header               | Check the CPS connection uses `X-API-Key` and the right key |
| 403 at the Transit Point   | Transit Point policy denied the caller or the target             | Read `deny_reason`; check the key id in the policy and the Trust Registry |
| 400 saving the surface     | Transit Point has no transit token and no caller authentication  | Add Transit Point caller authentication (Step 2.5)  |

More rows, including A2A proxy error codes, are in the [onboarding guide](../../copilot-studio/README.md#troubleshooting).
