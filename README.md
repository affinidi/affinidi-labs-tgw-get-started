# Agent Gateway (part of Affinidi Trust Fabric)

The Agent Gateway is an enterprise-grade gateway designed specifically for the emerging Agent-to-Agent AI ecosystem. Written in Rust for maximum performance and security, it provides comprehensive trust infrastructure, observability, and governance for AI agent communications across organizational boundaries, in ways that set it apart in the emerging AI observability space.

At its core, the Agent Gateway is a protocol-aware intercepting proxy for the Internet of AI Agents. This repository demonstrates gateway support for both A2A generations (`0.3` and `1.0`, using SDK `1.0.1`) and both legacy and modern MCP (`2024-11-05` and `2026-07-28`). The Gateway provides three fundamental capabilities:

- **Protocol inspection** (understanding A2A, AP2, UCP, MCP, OpenAI protocols)
- **Identity management** (issuing and validating durable and portable decentralized identities for agents to bridge the decentralized world to AI agents), and
- **Intelligent routing** (directing traffic based on surfaces, routes, and connection points)

Built on top of these foundations are advanced features for production deployments including circuit breakers, retry logic, rate limiting, real-time metrics and logging for traffic observability and management; metadata inspection and injection for use-cases such as API key
management.

## Introduction

This repository is designed to help you get started with Agent Gateway, introducing the core concepts and patterns for governing, coordinating, and managing agent-based workflows at scale.

Beyond a simple "hello world", this repo also includes a set of supporting tools and examples that allow you to explore how agent interactions behave under realistic conditions. In particular, these assets are intended to help you:

- Understand the end-to-end lifecycle of agent governance and coordination
- Assess how routing, policy enforcement, and interaction management contribute to overall system characteristics
- Experiment with different governance patterns and system configurations
- Begin forming a view of how this approach aligns with your non-functional requirements (e.g., latency, throughput, reliability)

> **Important Notes**
>
> This repository is provided as a learning and evaluation resource.
>
> - The included tools (e.g., scaffolding, test harnesses, sample workloads) are meant to simulate and surface governance and orchestration behaviour, not to represent production-ready implementations.
> - Results observed here should be used to inform your architecture decisions, particularly around coordination overhead, control points, and system trade-offs.
> - As this is an evolving space, patterns and implementations may change over time.

> **Feedback & Contributions**
>
> Your feedback is an important part of improving this experience. If you:
>
> - identify gaps, issues, or unexpected behaviours
> - want to propose improvements or additional scenarios
> - have insights from your own evaluations
>
> please share them through Issues or Pull Requests.

> This repo is not just about getting started—it's about helping you evaluate how to effectively govern and scale agent ecosystems in real-world scenarios.

## Goal: What you will build

Establish governed MCP and A2A connections by routing clients through the Agent Gateway, which manages identity, policy enforcement, and observability before forwarding requests to your local servers or cloud-deployed agents (e.g., Vertex AI Agent Engine).

![Before Agent Gateway](docs/images/before-affinidi-gateway.jpg)
![After Agent Gateway](docs/images/after-affinidi-gateway.jpg)

## 📋 Table of Contents

- [Try it in GitHub Codespaces](#try-it-in-github-codespaces-no-local-setup-required)
- [Protocol Support](#protocol-support)
- [Overview](#overview)
- [Project Structure](#project-structure)
- [Part 1: Run Agents Without Agent Gateway](#part-1-run-agents-without-agent-gateway)
  - [Prerequisites](#prerequisites)
  - [A2A Server (Local)](#a2a-server-local)
  - [MCP Server (Local)](#mcp-server-local)
  - [MCP Latest Protocol Lab](#mcp-latest-protocol-lab)
  - [A2A Vertex AI Agent](#a2a-vertex-ai-agent)
- [Part 2: Run Agents With Agent Gateway](#part-2-run-agents-with-agent-gateway)
  - [What is the Agent Gateway?](#what-is-the-agent-gateway)
  - [Prerequisites](#prerequisites-1)
  - [Setup Agent Gateway](#setup-agent-gateway)
    - [Option A: Managed Agent Gateway (Affinidi Developer Portal)](#option-a-managed-agent-gateway-affinidi-developer-portal)
    - [Option B: Run Agent Gateway yourself with Docker](#option-b-run-agent-gateway-yourself-with-docker)
  - [Copilot Studio Agent via Agent Gateway](#copilot-studio-agent-via-agent-gateway)
  - [MCP Server via Agent Gateway](#mcp-server-via-agent-gateway)
    - [Optional: Enable Authentication on the MCP Surface Route](#optional-enable-authentication-on-the-mcp-surface-route)
  - [A2A Server via Agent Gateway](#a2a-server-via-agent-gateway)
  - [A2A Vertex AI Agent via Agent Gateway](#a2a-vertex-ai-agent-via-agent-gateway)
  - [Create Identity for Your Agent or MCP Server](#create-identity-for-your-agent-or-mcp-server)
  - [Configuring MCP Caller Identity and Server (Managed) Identity](#configuring-mcp-caller-identity-and-server-managed-identity)
  - [Sample MCP Request & Response Messages](#sample-mcp-request--response-messages)
- [Part 3: A2A Agent Identity — Decentralized Identity](#part-3-a2a-agent-identity--decentralized-identity)
- [Part 4: Observability — Visualise Agent Gateway Metrics](#part-4-observability--visualise-agent-gateway-metrics)
- [Part 5: Identity and Credential Delegation](#part-5-identity-and-credential-delegation)
- [Part 6: Credential Delegation for A2A Agents (Microsoft Entra ID)](#part-6-credential-delegation-for-a2a-agents-microsoft-entra-id)
- [Use Cases](#use-cases)
  - [Cross-Org Secure Agent Communication](#cross-org-secure-agent-communication)
  - [Cross-Org Secure Agent Communication (Copilot Studio)](#cross-org-secure-agent-communication-copilot-studio)
  - [Vertex AI Agent Behind the Agent Gateway](#vertex-ai-agent-behind-the-agent-gateway)

---

## Protocol Support

The labs exercise the following Agent Gateway protocol versions:

| Protocol | Wire-protocol version                                                    | Lab                          | Notes                                                                                |
| -------- | ------------------------------------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------ |
| A2A      | [`0.3`](https://a2a-protocol.org/v0.3.0/specification/)                  | [`a2a/`](a2a/)               | Legacy A2A profile using `a2a-sdk==0.3.25`                                           |
| A2A      | [`1.0`](https://a2a-protocol.org/v1.0.0/specification/)                  | [`a2a-v1/`](a2a-v1/)         | Current A2A profile using `a2a-sdk==1.0.1`; requests must forward `A2A-Version: 1.0` |
| MCP      | [`2024-11-05`](https://modelcontextprotocol.io/specification/2024-11-05) | [`mcp/`](mcp/)               | Initialization-based MCP flow                                                        |
| MCP      | [`2026-07-28`](https://modelcontextprotocol.io/specification/2026-07-28) | [`mcp-latest/`](mcp-latest/) | Stateless modern MCP flow with per-request metadata and `server/discover`            |

> `1.0.1` is the A2A Python SDK release used by the v1 lab; the A2A wire
> protocol advertised in the agent card and request header is `1.0`.

---

## Try it in GitHub Codespaces (No Local Setup Required)

Don't want to install anything on your computer? GitHub Codespaces gives you a ready-to-use development environment entirely in your browser. You get a terminal, an editor, and all the tools pre-installed — nothing to download or configure.

> **What you need:** A free GitHub account is required. Codespaces is included in all plans with **60 free hours per month** on free accounts — no credit card needed for this demo.

### Step 1 — Open the repository in Codespaces

1. Go to this repository on GitHub.
2. Click the green **`< > Code`** button near the top-right of the page.
3. Select the **`Codespaces`** tab. This tab is only visible when you are signed in — create a free GitHub account first if you have not done so already.
4. Click **`Create codespace on main`**.

![alt text](docs/images/github/codespace-1.png)

> A new browser tab will open and the environment will take about a minute to set up. You will see a VS Code editor appear in your browser when it is ready.
> ![alt text](docs/images/github/codespace-2.png)

> **Heads up:** Codespaces automatically pauses after **30 minutes of inactivity** to save your free quota. If your server stops responding, just reopen the Codespace, re-run `./run.sh`, and re-forward the port.

### Step 2 — Open a terminal

If terminal tab is not visible inside the Codespace, click **Terminal → New Terminal** from the top menu bar (or press `` Ctrl+` ``). A terminal panel will appear at the bottom of the screen.

### Step 3 — Run the MCP Server

In the terminal, run:

```bash
cd mcp
./run.sh
```

You will see a message like `MCP server running on port 11000`. Leave this terminal running.

![alt text](docs/images/github/codespace-3.png)

### Step 4 — Forward the port and get your public URL

Codespaces automatically detects that port `11000` is in use and shows a notification. You can also find it yourself:

1. Click the **`Ports`** tab at the bottom of the screen (next to Terminal).
2. Find port **`11000`** in the list.
3. Right-click the row and choose **`Port Visibility → Public`** so the URL can be used from outside.
4. Copy the **`Forwarded Address`** URL — it looks like `https://<random-name>-11000.app.github.dev`.

![alt text](docs/images/github/codespace-4.png)

> **Tip:** This forwarded URL acts as your public endpoint, just like ngrok would on a local machine. You do **not** need to install ngrok.

### Step 5 — Test the MCP Server

Open a **second terminal** (Terminal → New Terminal) and run:

```bash
cd mcp
./test.sh https://<your-forwarded-address>
```

Replace `<your-forwarded-address>` with the URL you copied in Step 4. The test client will connect, list the available tools, and call the calculator and weather tools.

A successful run will print something like:

```
Connected to MCP server
Available tools: calculator, weather_forecast
Calculation: 15 + 27 = 42
Weather forecast for London: Partly cloudy, 18°C
```

If you see results like this, everything is working correctly.

---

### Running the A2A Server

Follow the same steps, but use the `a2a/` folder and port `10000`:

**Terminal 1 — start the server:**

```bash
cd a2a
./run.sh
```

**Ports tab — make port `10000` public** and copy the forwarded URL.
![alt text](docs/images/github/codespace-5.png)

**Terminal 2 — run the interactive client:**

```bash
cd a2a
./test.sh https://<your-forwarded-address-for-10000>
```

You can now type messages to the agent and see responses in real time.

---

### Connecting through the Agent Gateway from Codespaces

Once you have your Codespaces forwarded URLs, you can use them exactly like ngrok URLs in all the Agent Gateway steps in Part 2:

- When configuring an MCP Surface, set the **Target Endpoint URL** to your Codespaces forwarded address for port `11000`.
- For the latest MCP lab, forward port `11100` and set the **Target Endpoint URL** to `<forwarded-address>/mcp`.
- When configuring an A2A Surface, set the **Target Endpoint URL** to your Codespaces forwarded address for port `10000`.

![alt text](docs/images/a2a/a2a-surface-2.png)

Everything else stays the same — the Codespace keeps the server running while the Agent Gateway routes traffic to it.

> **Note:** The Vertex AI agent (in `a2a-vertex-agent/`) still requires a Google Cloud account and cannot be set up through Codespaces alone. All other demos work fully.

---

## Overview

| Component                         | Description                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| `a2a/`                            | Local A2A echo agent server + interactive client                                      |
| `a2a-v1/`                         | A2A v1.0.1 echo agent + automated gateway compatibility smoke test                    |
| `mcp/`                            | Local MCP server with calculator and weather tools                                    |
| `mcp-latest/`                     | Stateless MCP `2026-07-28` lab with modern request metadata and gateway validation    |
| `a2a-vertex-agent/`               | A2A agent deployed on Google Cloud Vertex AI Agent Engine                             |
| [`a2a-azure-foundry-hosted-agent/`](a2a-azure-foundry-hosted-agent/README.md) | Microsoft Foundry hosted agent with an A2A bridge, Entra M2M auth, and Agent Gateway credential delegation |
| `rest-api/`                       | REST API server with MCP proxy                                                        |
| `a2a-agent-identity/`             | Multi-agent server (Personal + Finance) with decentralized identity via Agent Gateway |
| `gateway-prometheus-integration/` | Scrape the Agent Gateway's native Prometheus endpoint and visualise it in Grafana     |

## Project Structure

```
affinidi-labs-tgw-get-started/
├── a2a/
│   ├── a2a_server.py        # A2A agent server implementation
│   ├── a2a_client.py        # Interactive A2A client
│   ├── requirements.txt
│   ├── run.sh               # Start the server
│   └── test.sh              # Test the server
├── a2a-v1/
│   ├── a2a_server.py        # A2A v1.0.1 agent server implementation
│   ├── a2a_client.py        # Interactive A2A v1 client
│   ├── smoke_test.py        # Agent-card and message round-trip verification
│   ├── requirements.txt
│   ├── run.sh               # Start the server
│   ├── test.sh              # Start the interactive client
│   ├── smoke_test.sh        # Run the automated smoke test
│   └── README.md            # Full lab guide
├── mcp/
│   ├── mcp_server.py        # MCP server implementation
│   ├── mcp_client.py        # MCP test client
│   ├── requirements.txt
│   ├── run.sh               # Start the server
│   └── test.sh              # Test the server
├── mcp-latest/
│   ├── mcp_server.py        # Stateless MCP 2026-07-28 server
│   ├── mcp_client.py        # Modern MCP test client
│   ├── requirements.txt
│   ├── run.sh               # Start the server on port 11100
│   ├── test.sh              # Test local or gateway endpoints
│   └── README.md            # Protocol comparison and wire examples
├── gateway-docker-guide/
│   ├── compose.yaml         # Run the Agent Gateway with Docker Compose (no build, no clone)
│   └── README.md            # Full guide: local trial, server setup, backup, upgrade
├── TRQP/
│   ├── README.md            # Why manage trust with Trust Tasks over DIDComm and TSP
│   └── trust-network-manager/
│       ├── server.mjs       # Node backend (no dependencies): TRQP queries and record API
│       ├── transports.mjs   # Transport discovery from the registry DID document
│       ├── bridge/          # Rust bridge: admin DID, signing, DIDComm and TSP
│       ├── public/          # Browser UI with wire inspector
│       └── README.md        # Setup and lab guide
├── a2a-vertex-agent/
│   ├── agent.py             # Vertex AI A2A agent definition
│   ├── a2a_client.py        # A2A client for the deployed agent
│   ├── deploy.py            # Deployment logic
│   ├── local_test.py        # Local testing
│   ├── requirements.txt
│   ├── run.sh               # Run local tests
│   ├── deploy.sh            # Deploy to Vertex AI
│   ├── test.sh              # Test the deployed agent
│   └── README.md            # Full Vertex AI setup guide
├── a2a-azure-foundry-hosted-agent/
│   ├── azure.yaml            # Microsoft Foundry hosted-agent and A2A endpoint definition
│   ├── src/agent-framework-agent-basic-responses/
│   │   ├── a2a_bridge.py     # A2A SendMessage bridge and agent identity extension
│   │   └── main.py           # Microsoft Agent Framework entry point with the bridge wired in
│   └── README.md             # Foundry, Entra M2M, and Agent Gateway setup guide
├── rest-api/
│   ├── api_server.py        # REST API server
│   ├── mcp_client.py        # MCP proxy client
│   └── run.sh
├── a2a-agent-identity/
│   ├── agents.py            # Multi-agent server (Personal + Finance agents)
│   ├── personal_agent.py    # Personal Assistant agent
│   ├── finance_agent.py     # Finance agent
│   ├── identity-extension.json  # Identity schema for Gateway credential issuance
│   ├── requirements.txt
│   ├── run.sh               # Start the server (with optional ngrok)
│   └── README.MD            # Full lab guide
├── gateway-prometheus-integration/
│   ├── docker-compose.yml          # Prometheus + Grafana stack
│   ├── prometheus.yml.template     # Scrape-config template (committed)
│   ├── dashboard-template.json     # Grafana dashboard template
│   ├── run.sh                      # Configure & start, supports N TGs
│   ├── grafana/provisioning/       # Auto-provisioned datasource + dashboards
│   └── readme.md                   # Full integration guide
├── auth0-mcp-surface/       # Chat surface: Google caller context + Auth0 delegation
│   ├── backend/             # FastAPI: API + serves the built UI (single origin)
│   ├── frontend/            # Astro + Alpine.js (static)
│   ├── Dockerfile           # single-container build (make docker-up)
│   ├── docker-compose.yml
│   ├── dev.sh               # two-server hot-reload (make dev)
│   └── README.md            # Full setup guide
├── a2a-credential-delegation/  # A2A agent behind Microsoft Entra ID, four ways in
│   ├── agent.py             # A2A v1.0 echo agent; JWT validation + live event log
│   ├── entra_auth.py        # Entra token validation, 2-legged vs 3-legged detection
│   ├── portal/              # Four-flow portal: wire traces, consent prompt, agent logs
│   ├── run.sh               # Starts agent + portal, fails closed on missing config
│   └── README.md            # Full lab guide
└── docs/
    └── images/              # Documentation images
```

> **`auth0-mcp-surface`** is the modern chat surface. It keeps
> **Google OAuth** as the caller context and uses the Agent Gateway to delegate
> **Auth0** credentials to the upstream MCP server (replacing the earlier Glean
> delegation). Frontend is static Astro + Alpine.js; backend is FastAPI.
>
> **Run it:** `make local-up` (single origin, one port → http://localhost:8642),
> `make dev` (hot reload), or `make docker-up`. For a public URL, forward port
> `8642` (Codespaces) or `ngrok http 8642` and pass `PUBLIC_BASE_URL=…`.
> See [auth0-mcp-surface/README.md](./auth0-mcp-surface/README.md).

---

# Part 1: Run Agents Without Agent Gateway

Run the agents locally or on Vertex AI and test them directly — no gateway involved.

## Prerequisites

- Python 3.10+
- pip and virtual environment support
- macOS/Linux (scripts use bash)
- ngrok (optional, for exposing local servers publicly)
- Ports 11000 and 11100 available for the MCP labs
- Google Cloud account with billing enabled (for Vertex AI agent only)

---

## A2A Server (Local)

A simple echo agent server implementing the A2A protocol.

### Start the Server

```bash
cd a2a
./run.sh [port]
```

Default port: `10000`

The script automatically creates a virtual environment, installs dependencies, and starts the server.

Available endpoints:

- `http://localhost:10000/.well-known/agent-card.json` - Agent card
- `http://localhost:10000/health` - Health check
- `http://localhost:10000/` - Root endpoint

### Test the Server

In a new terminal:

```bash
cd a2a

# Test locally
./test.sh http://localhost:10000

# Test via ngrok (if exposed publicly)
./test.sh https://<your-ngrok-url>
```

This starts an interactive client where you can chat with the agent. Type `exit` or press `Ctrl+C` to stop.

---

## MCP Server (Local)

A basic MCP server implementing JSON-RPC with calculator and weather tools.

### Start the Server

```bash
cd mcp
./run.sh
```

Default port: `11000`

Available endpoints:

- `http://localhost:11000/` - JSON-RPC endpoint
- `http://localhost:11000/health` - Health check

Available tools:

- `calculator` — Perform arithmetic operations (add, subtract, multiply, divide)
- `weather_forecast` — Get weather forecast (mock data)

### Test the Server

In a new terminal:

```bash
cd mcp

# Test locally
./test.sh http://localhost:11000

# Test via ngrok (if exposed publicly)
./test.sh https://<your-ngrok-url>
```

The test client initializes the connection, lists tools, calls the calculator and weather tools.

---

## MCP Latest Protocol Lab

The `mcp-latest/` lab implements the stateless MCP `2026-07-28` protocol used
by the latest Agent Gateway integration. It replaces the `initialize` handshake
with `server/discover`, carries protocol metadata on every request, mirrors MCP
method and name fields into HTTP headers, and returns the required
`resultType`, `ttlMs`, and `cacheScope` response fields.

> For the protocol comparison, supported methods, and complete request/response
> examples, see **[mcp-latest/README.md](mcp-latest/README.md)**.

### Start the latest server

```bash
cd mcp-latest
./run.sh
```

Default MCP endpoint: `http://localhost:11100/mcp`

### Test the latest server

```bash
cd mcp-latest

# Test locally
./test.sh http://localhost:11100

# Test through an Agent Gateway route
./test.sh https://<GATEWAY_HOST>/routes/<CHANNEL_PATH>
```

When configuring the MCP surface, set its managed-agent target to the public
server URL ending in `/mcp`.

---

## A2A Vertex AI Agent

A Currency Exchange A2A agent deployed on Google Cloud Vertex AI Agent Engine using Gemini.

> For the full setup guide covering installation, configuration, local testing and deployment, see **[a2a-vertex-agent/README.md](a2a-vertex-agent/README.md)**.

### Quick Steps

```bash
cd a2a-vertex-agent

# 1. Configure environment
cp .env.example .env        # Edit .env with your Google Cloud details

# 2. Install dependencies
pip install -r requirements.txt

# 3. Test locally (no deployment needed)
./run.sh

# 4. Deploy to Vertex AI (~5 minutes)
./deploy.sh

# 5. Test the deployed agent (direct Vertex AI)
./test.sh
```

---

# Part 2: Run Agents With Agent Gateway

Route your agents through the **Agent Gateway** to add identity management, observability, policy enforcement, and governed routing to all agent communications.

![Before Agent Gateway](docs/images/before-affinidi-gateway.jpg)
![After Agent Gateway](docs/images/after-affinidi-gateway.jpg)

## What is the Agent Gateway?

The Agent Gateway is an enterprise-grade gateway written in Rust for the Agent-to-Agent AI ecosystem. It provides:

- **Protocol inspection** — understands A2A, MCP, UCP, AP2, OpenAI protocols
- **Identity management** — issues and validates decentralized identities (DIDs) for agents
- **Intelligent routing** — directs traffic based on surfaces, routes, and policies
- **Observability** — real-time metrics, logging, and payload inspection
- **Zero-downtime hot reload** — update surface configs without dropping in-flight requests

### About Surfaces

Surfaces are the fundamental routing unit. Each surface defines:

- Where to listen (external URL / load balancer)
- Where to forward (upstream endpoint or proxy)
- Which protocol (A2A, MCP, MPX, etc.)
- Identity management, policies, metadata injection, and logging

## Prerequisites

- An Agent Gateway to connect to, either:
  - an Affinidi project with Agent Gateway enabled, or
  - Docker with Compose v2, to [run the gateway yourself](#option-b-run-agent-gateway-yourself-with-docker)
- Python 3.10+
- ngrok (for local MCP/A2A servers — **not needed** for Vertex AI agent)
- Ports 11000 and 10000 available
- Google Cloud account with billing enabled (for Vertex AI agent only)

---

## Setup Agent Gateway

Choose one way to get an Agent Gateway. The rest of this guide works the same with either.

### Option A: Managed Agent Gateway (Affinidi Developer Portal)

#### Step 1: Create Agent Gateway Configuration

1. Log in to the [Affinidi Developer Portal](https://portal.affinidi.com)
2. Select your project from the top left menu
3. Click on `Agent Gateway` in the left menu
4. Click `Create Configuration` and provide a name and description

![Alt text](docs/images/create-agent-gateway.jpg)

5. Wait until the deployment status is `Complete` (may take a few minutes)
6. Copy the Agent Gateway dashboard URL

![Alt text](docs/images/agent-gateway-done.jpg)

#### Step 2: Register and Login to Agent Gateway Control Plane

1. Open the Agent Gateway dashboard URL in your browser
2. **First-time users:**
   - Click `Register here`, enter a `username`, click `Register Passkey` (first user becomes admin)

   ![Alt text](docs/images/register-tw.jpg)

3. **Existing users:**
   - Enter your `username`, click `Sign in with Passkey`

   ![Alt text](docs/images/login-tw.jpg)

4. After login you will see the dashboard

![Alt text](docs/images/gateway-dashboard.jpg)

### Option B: Run Agent Gateway yourself with Docker

Run the gateway on your own computer or server from the published Docker image. You need Docker and one file, [`gateway-docker-guide/compose.yaml`](gateway-docker-guide/compose.yaml). You do not need to build source code or clone the gateway repository.

```bash
cd gateway-docker-guide
docker compose up -d
```

When the `agent-gateway` container is `healthy`, open **<http://localhost:8080/dashboard/>** and register. The first account becomes the administrator. Use `localhost`, not `127.0.0.1`: browsers do not allow passkeys on an IP address.

To change settings such as the ports, copy the example file with `cp .env.example .env` and edit `.env` **before the first start**. It lists every setting with its default value. The guide covers this, running on a server with a public HTTPS address, installing a certificate, protecting the secret keys, backup and restore, upgrades, and use without internet access: [gateway-docker-guide/README.md](gateway-docker-guide/README.md).

> The gateway version is set by the image in `compose.yaml`. The dashboard steps in the rest of this guide are the same for both options.

---

## Copilot Studio Agent via Agent Gateway

Copilot Studio agents do not support A2A ingress by default. To expose a Copilot Studio agent to A2A clients, route traffic through Agent Gateway using an A2A proxy and surface.

Use the step-by-step guide in [copilot-studio/](copilot-studio/).

---

## MCP Server via Agent Gateway

**Goal:** Route MCP JSON-RPC through the Agent Gateway with observability.

**Result:** A stable Gateway route URL you can use from your MCP client.

### 1. Start the MCP Server Locally

```bash
cd mcp
./run.sh
```

### 2. Expose via ngrok

The MCP server must be publicly accessible for the Agent Gateway to route to it:

```bash
ngrok http 11000
```

For a static domain:

```bash
ngrok http --url=<YOUR_NGROK_HOST> 11000
```

<a id="3-configure-mcp-surface-in-agent-gateway"></a>

### 3. Configure MCP Surface in Agent Gateway

1. Open the Agent Gateway dashboard and go to `Surfaces`.
2. Click `Add Surface` and select the `MCP Surface Starter` template.

   ![Agent Surfaces list](./mcp/docs/surface-list.jpg)
   ![Surface Starter templates](./mcp/docs/surface-starter-templates.jpg)

3. Select the `Managed Agent` element and enter the following details:
   - Select **Endpoint Type:** `Direct URL`
   - **Endpoint URL:** Your ngrok URL (public URL of your MCP server)

   ![Managed Agent on the surface canvas](./mcp/docs/surface-canvas-managed-agent.jpg)
   ![Managed Agent endpoint configuration](./mcp/docs/surface-managed-agent-config.jpg)

4. Review the flow, then click `Agent surface area`, set a name such as `MCP Weather Surface`, and click `Save`.

   ![Surface configuration](./mcp/docs/surface-config.jpg)

5. Open `Access Point` and copy the route URL (shown as `Route URL`, and in some tenants as `Channel Route`).
   Note: Update the prefix/custom path as needed.

   ![Access Point route URL](./mcp/docs/surface-access-point.jpg)

### 4. Test via Agent Gateway

```bash
cd mcp
./test.sh https://<GATEWAY_HOST>/routes/<CHANNEL_PATH>

# <CHANNEL_PATH> is the surface route path copied from Access Point.

# Example:
./test.sh https://digital-plastic.trustgateway.affinidi.io/routes/weight/iceberg
```

View traffic metrics and logs in the surface monitoring dashboard after testing.

![Surface monitoring](./mcp/docs/surface-monitoring.jpg)

If you want real-time capture for troubleshooting, click the `Capture` button in the `Monitoring` section and run the program.
![Surface capture](./mcp/docs/surface-capture.jpg)

### Optional: Enable Authentication on the MCP Surface Route

By default the MCP surface route is open. If you need to **lock down the route** so only authorised clients can call it, and/or **inject an API key** from the Agent Gateway to a protected upstream MCP server, follow the optional guide:

➡️ **[Enable Authentication on a Agent Gateway MCP Surface](mcp/enable-auth.md)**

Covers Target Authentication (gateway → upstream) — store a secret once in the Agent Gateway and have it injected into every forwarded request. Includes screenshots and `curl` test commands. The same pattern applies to A2A surfaces.

---

## A2A Server via Agent Gateway

**Goal:** Route A2A traffic through the Agent Gateway with observability.

**Result:** A stable Gateway route URL you can use from your A2A client.

### 1. Start the A2A Server Locally

```bash
cd a2a
./run.sh
```

### 2. Expose via ngrok

```bash
ngrok http 10000
```

For a static domain:

```bash
ngrok http --url=<YOUR_NGROK_HOST> 10000
```

### 3. Configure A2A Surface in Agent Gateway

1. Open the Agent Gateway dashboard and go to `Surfaces`.
2. Click `Add Surface` and select the `A2A Surface Starter` template.

![Alt text](docs/images/a2a/a2a-surface-1.png)

3. Select the `Managed Agent` element and enter the following details:
   - Select **Endpoint Type:** `Direct URL`
   - **Endpoint URL:** Your ngrok URL (public URL of your MCP server)
   - Note: Make sure your endpoint URL does not have slash(`/`) at the end of url

![Alt text](docs/images/a2a/a2a-surface-2.png)

4. Review the flow, then click `Agent surface area`, set a name such as `A2A Simple Surface`, and click `Save`.

![Alt text](docs/images/a2a/a2a-surface-3.png)

5. Open `Access Point` and copy the route URL (shown as `Route URL`, and in some tenants as `Channel Route`).
   Note: Update the prefix/custom path as needed.

![Alt text](docs/images/a2a/a2a-surface-4.png)

### 4. Test via Agent Gateway

```bash
cd a2a
./test.sh https://<GATEWAY_HOST>/agents/<CHANNEL_PATH>

# Example:
./test.sh https://demo-gateway.proxy.apse1.octo.affinidi.io/agents/ocean/superior
```

View traffic metrics and logs in the surface monitoring dashboard after testing.

![Alt text](docs/images/a2a/a2a-surface-5.png)

---

## A2A Vertex AI Agent via Agent Gateway

**Goal:** Route Vertex AI Agent Engine A2A traffic through the Agent Gateway.

**Result:** A stable Gateway route URL — your client talks to the Gateway instead of Vertex AI directly.

> No local server or ngrok needed. The Agent Gateway points directly to your Vertex AI A2A endpoint.

### 1. Deploy the Vertex AI Agent

Follow the full guide in **[a2a-vertex-agent/README.md](a2a-vertex-agent/README.md)** or run:

```bash
cd a2a-vertex-agent
./deploy.sh
```

After deployment you'll have a Vertex AI regional base URL:

```
https://<LOCATION>-aiplatform.googleapis.com
# Example: https://us-central1-aiplatform.googleapis.com
```

### 2. Configure A2A Surface in Agent Gateway

Follow the steps in [Part 2 → A2A Server via Agent Gateway → 3. Configure A2A Surface in Agent Gateway](#3-configure-a2a-surface-in-agent-gateway) to create an A2A surface, and set the target endpoint URL to your Vertex AI public URL.

### 3. Test via Agent Gateway

```bash
cd a2a-vertex-agent
./test.sh https://<GATEWAY_HOST>/agents/<CHANNEL_PATH>

# Example:
./test.sh https://pillar-channel.trustgateway.affinidi.io/agents/native/bandit
```

Or run directly:

```bash
python a2a_client.py https://<GATEWAY_HOST>/agents/<CHANNEL_PATH>
```

> The client still contacts the real Vertex AI management API to look up the deployed agent, but all A2A messaging is routed through the Agent Gateway.

View traffic metrics and logs in the surface monitoring dashboard after testing.

---

## Create Identity for Your Agent or MCP Server

The Agent Gateway can issue a decentralized identity (DID) for the **agent or MCP server itself** — a cryptographically signed Verifiable Presentation (VP) that is automatically injected into responses:

- **A2A surface** — VP is injected into the agent card response and every A2A message response
- **MCP surface** — VP is injected into every MCP response

### Enable Agent Identity

1. Edit the A2A or MCP surface you created
2. Click on the `Agent Identity` tab
3. Enable **Agent Identity** and paste the identity schema matching the fields declared in your agent card extension
4. Save the configuration

   ![Configure surface identity schema](docs/images/surface-identity-schema.jpg)

5. Call the agent card or send a message through the Agent Gateway — the VP carrying the agent's identity will be injected automatically into each response

   ![Identity element on the surface canvas](docs/images/surface-identity-canvas.jpg)
   ![Injected agent identity shown in the surface dashboard](docs/images/channel-mcp-identity-dashboard.jpg)

> For a detailed walkthrough with identity schema configuration and sample request/response messages, see the **[A2A Agent Identity lab](a2a-agent-identity/README.MD)**.

---

## Configuring MCP Caller Identity and Server (Managed) Identity

### Concepts

- **Server / managed identity** (`protected_identity` slot) identifies the MCP server behind the surface. The gateway reads it from the server's response.
- **Caller identity** (`inbound_identity` slot) identifies the MCP client. The gateway reads it from the request.
- Both use payload extraction. The gateway reads a JSON object from `_meta` and issues a DID from the fields marked `x-identity: true`.

### Where the identity goes

| Direction | `_meta` key | Slot |
| --- | --- | --- |
| Response (server to gateway) | `serverIdentity` (default) | `protected_identity` |
| Request (client to gateway) | `agentIdentity` (set `meta_field` to the same name) | `inbound_identity` |

- `_meta` may be at the top level of the message or inside `params` (request) or `result` (response).
- The server must return the identity on every successful response, including `initialize`. Error replies are treated as anonymous.
- If the slot's `meta_field` differs from `serverIdentity`, the gateway tries that name first and then falls back to `serverIdentity`.

### Server Identity (Managed Identity) Configuration

#### Server Identity Example

The MCP server returns its identity in the response:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": { "content": [] },
  "_meta": {
    "serverIdentity": { "name": "Simple MCP Server" }
  }
}
```

#### Server Identity Schema

The server payload is validated unwrapped, so the schema root has the fields directly:

```json
{
  "type": "object",
  "properties": {
    "name": { "type": "string", "x-identity": true }
  },
  "required": ["name"]
}
```

**Visual Configuration Reference:**

![Server Identity Schema Configuration](mcp/docs/gw-server-identity-schema.png.png)

> **Note:** The server schema describes `{ "name": "..." }` directly. It does not describe the raw `_meta` JSON wrapper.

### Caller Identity Configuration

#### Caller Identity Example

The MCP client sends its identity in the request:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "_meta": {
    "agentIdentity": {
      "name": "MCP Test Client",
      "version": "1.0.0"
    }
  },
  "params": {
    "name": "weather_forecast",
    "arguments": { "city": "New York" }
  }
}
```

#### Caller Identity Schema

The caller payload is wrapped under the `meta_field` name before validation, so the schema root contains `agentIdentity`:

```json
{
  "type": "object",
  "properties": {
    "agentIdentity": {
      "type": "object",
      "properties": {
        "name": { "type": "string", "x-identity": true },
        "version": { "type": "string", "x-identity": true }
      },
      "required": ["name", "version"]
    }
  },
  "required": ["agentIdentity"]
}
```

**Visual Configuration Reference:**

![Caller Identity Schema Configuration](mcp/docs/gw-caller-identity-schema.png)

> **Note:** The caller schema describes `{ "agentIdentity": { "name": "...", "version": "..." } }`. It does not describe the raw `_meta` JSON wrapper.

### Key Differences Between Schemas

| Aspect | Server Identity | Caller Identity |
| --- | --- | --- |
| `_meta` field name | `serverIdentity` | `agentIdentity` |
| Schema wrapping | Unwrapped (direct fields) | Wrapped (under `agentIdentity`) |
| Example fields | `name` | `name`, `version` |
| Returned in | Response | Request |

### Choosing what to enable

- **Server identity only:** configure `protected_identity` only. Callers are not identified.
- **Caller identity only:** configure `inbound_identity` and leave `protected_identity` unset. The server is treated as anonymous.
- **Both:** configure both with the separate schemas above.

### Troubleshooting table

| Error | Cause | Fix |
| --- | --- | --- |
| `422 identity_extension_missing`, slot `protected_identity` | The server's response has no `_meta.serverIdentity` (or the configured `meta_field`), or its fields don't match the schema | Return the identity in every success response, including `initialize`. Check the key name and the schema |
| `422 identity_validation_failed`, slot `inbound_identity`, "Identity field 'name' ... not found" | The caller schema is flat. It must be wrapped under `agentIdentity` | Use the wrapped schema (with `agentIdentity` wrapping) from the Caller Identity section |
| Response VP shows the caller's fields, not the server's | `protected_identity` is not configured | Add the slot with its own unwrapped schema |

### Notes for the author

- Stored caller fields use dotted names (for example `agentIdentity.name`). Server fields are plain (`name`).
- Verify against a running gateway before publishing: send a request and check the response VP's `workloadBinding` for the expected fields.

---

## Sample MCP Request & Response Messages

This section shows the complete message flow through the Agent Gateway and how responses are enriched with the **agent's** identity credentials.

### 1. Client Sends MCP Request

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "calculator",
    "arguments": { "operation": "add", "a": 15, "b": 27 }
  }
}
```

### 2. Client Receives Response with Agent's Verifiable Identity

The Agent Gateway intercepts the response from the agent and injects a cryptographically signed W3C Verifiable Presentation proving the **agent's** identity:

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "result": {
    "content": [{ "type": "text", "text": "Calculation: 15 + 27 = 42" }]
  },
  "_meta": {
    "https://fabric.affinidi.io/extensions/agent-identity-credential/v1": {
      "verifiablePresentation": {
        "@context": ["https://www.w3.org/ns/credentials/v2"],
        "type": ["VerifiablePresentation"],
        "holder": "did:webvh:pillar-channel.trustgateway.affinidi.io:channel:c034ebb9-...",
        "verifiableCredential": {
          "type": ["VerifiableCredential", "AgentIdentityCredential"],
          "credentialSubject": {
            "id": "did:webvh:pillar-channel.trustgateway.affinidi.io:channel:c034ebb9-...",
            "identityFields": { "name": "Simple MCP Server" }
          },
          "issuer": "did:webvh:pillar-channel.trustgateway.affinidi.io",
          "proof": {
            "type": "DataIntegrityProof",
            "cryptosuite": "eddsa-rdfc-2022",
            "...": "..."
          }
        }
      },
      "did": "did:webvh:pillar-channel.trustgateway.affinidi.io:channel:c034ebb9-..."
    }
  }
}
```

Key fields in the injected credential:

- `holder` — the **agent's** DID (Decentralized Identifier) issued by the Agent Gateway
- `credentialSubject.identityFields` — identity metadata from the **agent's** card or response
- `issuer` — the Agent Gateway's DID
- `proof` — cryptographic signature ensuring authenticity

## Reporting technical issues

If you have a technical issue with the project's codebase, you can also create an issue directly in GitHub.

---

## Part 3: A2A Agent Identity — Decentralized Identity

This lab shows how to give AI agents a **cryptographic, verifiable identity** using the Agent Gateway. A multi-agent server (Personal Assistant + Finance Agent) exposes A2A endpoints. When routed through a Agent Gateway A2A surface with Agent Identity enabled, the gateway automatically issues a **Verifiable Presentation (VP)** signed with Ed25519 — injecting it into every agent card and message response.

**What you will learn:**

- How to declare identity fields in an agent card using the `agent-identity-credential` extension
- How to create A2A surfaces in Agent Gateway with a custom identity schema
- How the Agent Gateway issues a `did:webvh` DID and a signed `AgentIdentityCredential` VC for each agent
- How VPs are injected into A2A agent card responses and message responses

➡️ **[View the full lab guide](a2a-agent-identity/README.MD)**

---

## Part 4: Observability — Visualise Agent Gateway Metrics

The Agent Gateway exposes a **native Prometheus endpoint** at
`https://<YOUR_TGW_HOST>/api/v1/metrics/prometheus` covering request
volume, success/fault rates, latency histograms, throughput, active
connections, and unique agent identities.

The [`gateway-prometheus-integration/`](gateway-prometheus-integration/) folder
is a self-contained, customer-shareable bring-up: Prometheus scrapes
the Agent Gateway directly (no agent, no OTel Collector, no tunnels)
and Grafana auto-provisions a dashboard per Agent Gateway.

**What you get:**

- `docker compose` stack — Prometheus + Grafana, ready in seconds
- One scrape job and one Grafana dashboard **per Agent Gateway**,
  named automatically from the host's subdomain
  (e.g. `acme-demo.trustgateway.affinidi.io` → dashboard
  _Agent Gateway — acme-demo.trustgateway_)
- Supports **any number of Agent Gateways** in one stack
- `prometheus.yml` and the generated dashboards are gitignored so real
  hostnames stay local

**Quick start:**

```bash
cd gateway-prometheus-integration
./run.sh <YOUR_TGW_HOST>                  # e.g. acme-demo.trustgateway.affinidi.io
# or several at once:
./run.sh <YOUR_TGW_HOST_1> <YOUR_TGW_HOST_2>
```

Then open Grafana at http://localhost:3000 (admin / admin).

➡️ **[View the full integration guide](gateway-prometheus-integration/readme.md)**

---

## Part 5: Identity and Credential Delegation

Establish governed MCP connections where the Agent Gateway bridges **caller context** (who the user is) with **credential delegation** (what credentials the upstream MCP server receives) — enabling secure, user-scoped access to protected MCP servers with automatic consent management.

This lab walks you through building a browser-based chat surface that routes MCP requests through the Agent Gateway. The gateway verifies the caller's identity via OAuth JWT, delegates credentials to the upstream MCP server on a per-user basis, and handles the consent flow automatically when upstream access is needed.

**What you will learn:**

- How to configure OAuth JWT verification as the caller context
- How to set up credential delegation for gateway-to-MCP-server authentication
- How to extract user identity from JWT claims to scope delegated credentials per user
- How to implement on-demand consent with automatic popup-based authorization
- How the complete flow ensures only authorized users access protected upstream resources

> This demo uses **Google OAuth** for caller context and **Auth0 OAuth** for credential delegation — but the pattern works with any OAuth 2.0 provider (Okta, Azure AD, etc.).

➡️ **[View the complete setup guide](auth0-mcp-surface/README.md)**

---

## Part 6: Credential Delegation for A2A Agents (Microsoft Entra ID)

Where Part 5 delegates credentials to an upstream **MCP server**, this lab does the same for an **A2A agent** — and makes the difference between the OAuth flows visible by letting you walk all four of them against one agent.

The agent accepts nothing but a valid Microsoft Entra ID JWT. What changes between flows is **who obtains that token and who stores it**:

| Flow | Route                       | Caller holds      | Who runs the OAuth flow          | Agent logs caller as |
| ---- | --------------------------- | ----------------- | -------------------------------- | -------------------- |
| 1    | Guest, no gateway           | nothing           | nobody                           | **401 rejected**     |
| 2    | Entra sign-in, no gateway   | user access token | the portal (confidential client) | `user`               |
| 3    | Gateway, user consent       | gateway API key   | **the gateway** (3-legged)       | `user`               |
| 4    | Gateway, machine to machine | gateway API key   | **the gateway** (2-legged)       | `application`        |

The lab is split into two phases, so you prove the agent and your Entra app registration work **before** any gateway configuration enters the picture:

| Phase       | What you run                          | Goal                                               |
| ----------- | ------------------------------------- | -------------------------------------------------- |
| **Phase 1** | Agent + portal only (flows 1 and 2)   | See the 401, then a working user token             |
| **Phase 2** | Add two gateway surfaces (flows 3, 4) | Let the gateway own the OAuth handshake and tokens |

**What you will learn:**

- How Agent Gateway's credential delegation performs the OAuth 2.0 handshake on a caller's behalf and maintains the resulting tokens per caller
- The practical difference between **2-legged** (`/.default`, app roles, `idtyp: app`) and **3-legged** (`agent.access` in `scp`, `upn`) tokens — and why requesting the wrong scope yields a valid token your agent must still reject
- How to configure two credential providers, an API-key caller context, and a Rego source-auth policy on an A2A surface
- How the `consent_required` handshake works: the gateway returns an authorization URL, receives the code on its own callback, and injects the token from then on
- How to read the agent's own log to compare the claims each flow produces, side by side

> The portal shows the full A2A JSON-RPC request and response for every call, decodes the bearer token it sends, and includes a live drawer of everything the agent receives — including calls made by `curl` or another app.

➡️ **[View the complete lab guide](a2a-credential-delegation/README.md)**

> **Choosing a credential provider type?** The [Credential Providers Guide](feature-guide/credential-providers/README.md) covers all four OAuth types (Client Credentials, Authorization Code, JWT Bearer for Google service accounts, and Client Credentials JWT with a certificate), which IdPs support each, and how to use them for target authentication or credential delegation.

---

## Use Cases

The `use-cases/` directory contains end-to-end labs that demonstrate how to apply the Agent Gateway to realistic, production-oriented scenarios. Each use case builds on the gateway concepts introduced in the earlier parts and focuses on a specific cross-organization or cross-system communication pattern.

---

### Cross-Org Secure Agent Communication

**Directory:** [`use-cases/secure-agent-communication/`](use-cases/secure-agent-communication/)

A hands-on lab where two independent organizations — **Org A (Thatcher Corp)** and **Org B (Dexter Labs)** — each run their own portal and AI agent. The lab walks you through two phases:

| Phase       | What you run                              | Goal                                  |
| ----------- | ----------------------------------------- | ------------------------------------- |
| **Phase 1** | Agents + portals with a direct connection | Understand the A2A flow               |
| **Phase 2** | Add Affinidi Trust Gateway                | Add auth, policy, identity, and trust |

**What you will learn:**

- How to run cross-org A2A communication with and without the gateway
- How to add JWT-based token validation and caller identity verification
- How to enforce access policy between organizations
- How to establish cross-org trust using Fabric Connections and Trust Registry

**Key concepts covered:** Fabric Connection, Trust Registry, Policy enforcement, API key auth, A2A Surfaces

➡️ **[View the lab guide](use-cases/secure-agent-communication/README.md)**

---

### Cross-Org Secure Agent Communication (Copilot Studio)

**Directory:** [`use-cases/copilot-studio-agent-communication/`](use-cases/copilot-studio-agent-communication/)

A low-code variant of the secure agent communication lab that replaces custom Python agents with **Microsoft Copilot Studio** agents. The gateway concepts are identical, but the agent implementation uses CPS's built-in Direct Line API — no custom agent code required.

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
           │           Fabric Connection                     │
           └─────────────────────────────────────────────────┘
```

**What you will learn:**

- How the Gateway's A2A Proxy bridges the A2A protocol to Copilot Studio's Direct Line API
- How to configure two CPS agents across separate organizations to communicate securely
- How to apply the same gateway concepts (Fabric Connection, Trust Registry, Policy, API key auth) in a low-code environment
- How to test and validate cross-org agent calls via curl and CPS test chat

**Key concepts covered:** A2A Proxy, Direct Line, Fabric Connection, Trust Registry, Policy enforcement, API key auth

➡️ **[View the lab guide](use-cases/copilot-studio-agent-communication/README.md)**

---

### Vertex AI Agent Behind the Agent Gateway

**Directory:** [`use-cases/vertex-agent-gateway-auth/`](use-cases/vertex-agent-gateway-auth/)

Deploy an A2A agent to **Vertex AI Agent Engine** and expose it through the gateway. Callers hold only a gateway API key; the gateway authenticates to Google as a service account with the **JWT Bearer** credential provider.

**What you will learn:**

- The minimum Google Cloud setup (three APIs, a staging bucket, one service account role) to run an A2A agent on Agent Engine
- How to configure an Access Point and Managed Agent for Agent Engine's A2A 0.3 HTTP+JSON endpoint
- How to keep Google credentials out of callers with Target Authentication

**Key concepts covered:** Credential providers, JWT Bearer, Target Authentication, API key auth, A2A Surfaces

➡️ **[View the lab guide](use-cases/vertex-agent-gateway-auth/README.md)**

---

### Trust Network Manager: Publish and Query Trust Records

**Directory:** [`TRQP/trust-network-manager/`](TRQP/trust-network-manager/)

A small web app that runs TRQP queries against a hosted Trust Registry and lets an admin publish, edit, delete and list trust records through the registry's Trust Task API. A wire inspector shows each request, response and handshake trace, so you can compare the transports side by side.

**What you will learn:**

- How to set up a mediator, a Trust Registry and an admin DID with the authorities it may write under
- How the same TRQP query travels over HTTPS, DIDComm and TSP, and why record management needs a signed Trust Task
- How a client discovers transports from the registry's DID document and falls back when one is not advertised
- What an app needs (identity, mediator login, signing, retries) to talk to a registry, mapped to sample code

**Key concepts covered:** Trust Registry, TRQP, Trust Tasks, DIDComm, TSP, Mediator, did:web discovery

➡️ **[Why this matters: managing trust with Trust Tasks](TRQP/README.md)** · **[View the lab guide](TRQP/trust-network-manager/README.md)**
