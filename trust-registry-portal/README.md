# Trust Registry Portal

Sample web app for a hosted TRQP trust registry. It shows the registry URL and DIDs, runs TRQP queries over several transports with a wire inspector, and lets an admin publish, edit, delete and list records.

> **Note:** This is a learning and evaluation sample, not a production implementation. For how a Trust Registry fits with Agent Gateway, see the [Trust Registry guide](../feature-guide/trust-registry-guide.md).

## Setup

Four steps, in this order. The registry and mediator are not part of this repo.

### 1. Mediator

Host a DIDComm mediator from the [Affinidi developer portal](https://portal.affinidi.com/messaging) (or any DIDComm mediator that supports TSP relay, if you want TSP). Note its DID; it becomes `MEDIATOR_DID` in both the registry and this portal. The registry needs a mediator that answers the `messaging/account/*` Trust Tasks (affinidi-messaging-mediator 0.31.0 or later).

### 2. Trust Registry

Clone [affinidi-trust-registry-rs](https://github.com/affinidi/affinidi-trust-registry-rs), create the registry's identity, configure `.env` and run it as a container.

```bash
git clone https://github.com/affinidi/affinidi-trust-registry-rs.git
cd affinidi-trust-registry-rs

# Writes .env (ENABLE_DIDCOMM, MEDIATOR_DID, PROFILE_CONFIG, storage) and a new did:web identity.
# It does not prompt for values: pass them as flags. --didweb-url is required for did:web and
# sets the DID (did:web:<host>). Add --non-interactive for CI. Admin DIDs can be added later (step 3).
TR_PUBLIC_URL=https://<public host of the registry> \
cargo run --bin setup-trust-registry --features="dev-tools" -- \
  --mediator-did=<MEDIATOR_DID> --did-method=web --didweb-url=https://<public host of the registry>

# The tool writes did.json: host it at https://<public host>/.well-known/did.json
# (the registry also serves it itself once running).

# image with the TSP binding (omit FEATURES if you do not need TSP)
docker build --build-arg FEATURES=tsp -f trust-registry/Dockerfile -t trust-registry:local .
```

Key `.env` settings:

```
TR_PUBLIC_URL=https://<public host of the registry>   # advertised as TRQPRest; did:web resolves here
MEDIATOR_DID=<mediator DID>
PROFILE_CONFIG=<written by setup>                      # the registry's DID and keys; keep it secret
ENABLE_DIDCOMM=true
ENABLE_TSP=true                                        # needs the tsp build and ENABLE_DIDCOMM=true
TR_STORAGE_BACKEND=csv                                 # csv, fjall, redis or dynamodb
ADMIN_DIDS=                                            # filled in step 3
ADMIN_AUTHORITIES=                                     # filled in step 3
CORS_ALLOWED_ORIGINS=<portal origin, if you call the registry from a browser>
```

Run it with `docker compose up -d` (port 3232, bound to loopback by default; put TLS and a public hostname in front of it). Check `GET /health` and `GET /.well-known/did.json`: the DID document should list `TRQPRest`, `DIDCommMessaging` and, with TSP, `TSPTransport`.

### 3. Admin DID and authorities

1. Build the bridge: `cd bridge && cargo build --release` (needs Rust; the first build takes a few minutes).
2. `cp .env.example .env` and set `TRUST_REGISTRY_URL`, `TRUST_REGISTRY_DID` and `MEDIATOR_DID` (the same values the registry uses).
3. Run `npm start` once. With no identity yet, the bridge generates a new `did:peer` admin DID (Ed25519 signing key and X25519 key agreement key, with the mediator as its DIDComm service), saves it with its private keys in `conf/user_config.json` (written with owner-only permissions), prints the DID and stops. Copy the printed DID for the next step. To read it again later: `grep -o '"did:peer[^"]*"' conf/user_config.json | head -1`.
   - `conf/user_config.json` holds private keys. It is git-ignored: never commit or share it. Back it up securely; if you lose it, the admin DID is lost.
   - To create a different admin DID, stop the portal, delete `conf/user_config.json`, and run `npm start` again. Then update `ADMIN_DIDS` and `ADMIN_AUTHORITIES` in the registry.
   - `.env` is git-ignored too; only `.env.example` (no secrets) is committed.
4. Authorities are the DIDs the admin may write records under (for example `did:web:community-a.example`). They are identifiers only, with no keys. Add the admin DID and the authorities to the registry's `.env`, with the JSON map on one line:

```
ADMIN_DIDS=<admin DID>
ADMIN_AUTHORITIES={"<admin DID>":["did:web:community-a.example","did:web:community-b.example","did:web:community-c.example"]}
```

5. Restart the registry so it reads them: `docker compose up -d --force-recreate trust-registry`.

The admin may always write under its own DID. The Publish record dialog offers the three example authorities above; edit `EXAMPLE_AUTHORITIES` in `public/app.js` to change them.

### 4. Run the portal

`npm start`, then open http://localhost:3100. `npm start` stops any process already listening on the port (default 3100) first; `npm run start:plain` does not. The header shows the registry and bridge status, and the Transport card greys out any transport the registry does not advertise.

## Components

| Component | What it is |
|---|---|
| Portal | Browser UI in `public/` |
| Backend | `server.mjs`, a plain Node server (no framework) |
| Bridge | Rust child process in `bridge/`. Holds the admin DID and keys, signs, encrypts and talks DIDComm |
| Mediator | DIDComm relay between the bridge and the registry |
| Registry | The hosted trust registry |

## Transports and formats

Pick a transport and a message format in the Transport card.

| Transport | Format | Read (authorization, recognition) | Insert, update, delete, list |
|---|---|---|---|
| HTTPS | Trust Task `0.2` | yes | no |
| HTTPS | Plain TRQP (ToIP JSON) | yes | no |
| DIDComm | Trust Task `0.2` | yes | yes, admin DID only |
| DIDComm | Plain TRQP (`trqp/1.0`) | yes | no |
| TSP | Trust Task `0.2` | yes | yes, admin DID only |

Plain TRQP is unsigned and read-only. Records can only be managed over DIDComm or TSP with Trust Task. Plain TRQP does not exist for TSP, so that option is disabled when TSP is selected. The portal disables the record buttons otherwise and shows a note naming the current selection.

## Flows

HTTPS (anonymous, no bridge):

```
Portal -> Backend -> Registry   POST /trust-tasks | /authorization | /recognition
```

DIDComm:

```
startup: Backend spawns Bridge; Bridge loads the admin DID, logs in to the Mediator
         (signs its auth challenge), sets the mediator ACL, prints "ready".
request: Portal -> Backend -(stdin JSON line)-> Bridge -> Mediator -> Registry
         Trust Task: Bridge signs the document, wraps it in a DIDComm message, encrypts it.
         Plain trqp/1.0: Bridge sends an encrypted, unsigned query-authorization/recognition.
reply:   Registry -> Mediator -> Bridge (matched by thread id) -(stdout "@@" line)-> Backend -> Portal
```

The registry verifies the Trust Task signature and checks the sender against `ADMIN_DIDS`, and the `authorityId` against the admin's own DID or `ADMIN_AUTHORITIES`.

TSP (Trust Spanning Protocol):

```
request: Portal -> Backend -> Bridge -> Mediator (TSP relay) -> Registry
         Bridge signs the Trust Task, wraps it as {type: trust-tasks-tsp ENVELOPE_TYPE, document}
         and seals it in a TSP Direct message (affinidi-tsp via the SDK).
reply:   Registry -> Mediator -> Bridge (sender verified, matched by document id) -> Backend -> Portal
```

TSP frames share the bridge's single mediator websocket with DIDComm. Relationships are created on first contact. The registry limits them (`TR_TSP_MAX_RELATIONSHIPS`, `TR_TSP_MAX_NEW_RELATIONSHIPS_PER_MINUTE`) and drops refused ones silently, so the bridge treats silence as a refusal: it resets the relationship, backs off and resends the same signed document (same id, so the registry dedups) up to 3 times, then fails with an error naming the limits. A reply with `retryable: true` is retried the same way. The registry needs `ENABLE_TSP=true` and a `--features tsp` build.

### Transport discovery

The backend resolves the registry's DID document (`did:web`) and reads its services: `TRQPRest` is HTTPS, `DIDCommMessaging` is DIDComm, `TSPTransport` is TSP. The UI disables transports that are not advertised. A request for a transport that is not advertised falls back to the next advertised one (order: requested, DIDComm, TSP, HTTPS; writes skip HTTPS), and the wire panel says so. If the DID document cannot be resolved nothing is filtered. The logic is in `transports.mjs`; `server.mjs` calls `dispatch()` and per-transport adapters, so call sites do not branch on the protocol.

### Wire inspector

Shows the request, the response and a **Handshake trace**: timestamped steps for the operation (signing, encryption or TSP sealing, relationship formation, retries, reply matching). The bridge records the steps and returns them with each reply. The bridge's startup mediator login is not part of a per-operation trace.

## Records

- **Publish record** opens a dialog: record type first, then authority, entity, action, resource, the flag for that type (authorized or recognized), and optional valid-from/until date-times (entered in local time, sent as UTC).
- The **Records** table merges the listing across all authorities, with per-row Edit and Delete.
- Insert fails if the key exists; Update fails if it does not.

## Hosting and bootstrapping

### Hosting the Trust Registry and the Mediator

The portal only consumes these. A real deployment hosts both.

| Part | Role | Network needs |
|---|---|---|
| Trust Registry service | Stores trust records, serves the Trust Task API over HTTPS, DIDComm and TSP, signs its replies | Inbound: one HTTPS port (default `3232`, `LISTEN_ADDRESS`) for HTTPS and `/health`. Outbound: a websocket to the mediator, a connection to its storage backend, and the secret store. No inbound port for DIDComm or TSP |
| Mediator | Relays DIDComm and TSP frames between clients and the registry; holds queued messages until each side picks them up | Inbound: HTTPS and websocket from clients and from the registry. Needs a public DID document so both sides can resolve it |
| Storage | Trust records, accepted-document record, capability state | One of `csv`, `fjall` (single node), `redis`, `dynamodb` (shared, for several replicas) |
| Secret store | The registry's DID keys | `TR_SECRETS_BACKEND`: file (dev only), OS keyring, AWS, GCP, Azure, Vault |
| DNS and TLS | `did:web` of the registry resolves to `https://<host>/.well-known/did.json`, which must advertise the services | Public hostname and certificate |

Multi-node layout (one region, replicas behind a load balancer):

```
                  clients (portal backends, bridges)
                     |HTTPS                 |wss (DIDComm / TSP)
               +-----v------+          +-----v------+
               | LB / TLS   |          | LB / TLS   |
               +--+------+--+          +-----+------+
                  |      |                   |
          +-------v-+ +--v------+      +-----v-----+   shared store
          | TR      | | TR      |      | Mediator  |   (Redis for the mediator)
          | replica | | replica |      | replicas  |
          +----+----+ +----+----+      +-----^-----+
               |           |  outbound wss   |
               +-----------+-----------------+
               |
      +--------v---------+     +----------------+
      | Redis / DynamoDB |     | Secret store   |
      | (trust records)  |     | (DID keys)     |
      +------------------+     +----------------+
```

What matters when scaling:

- **Replicas of the registry** need a shared backend (`redis` or `dynamodb`). `csv` and `fjall` are single-process. Writes are atomic on Redis and DynamoDB, so two replicas cannot both create the same record.
- **Capability state** (which Trust Tasks are enabled) is shared on Redis and DynamoDB and re-read every `TR_CAPABILITY_REFRESH_SECS`, so a change on one replica reaches the others after at most that interval. With the other backends, one process only.
- **Not shared between replicas:** the record of accepted document ids (kept in memory for about seven minutes), so a retried write that lands on another replica is not deduplicated there; and the TSP relationship store (`TR_MESSAGING_STORE_PATH`, a local directory), so TSP replicas need sticky routing or per-replica identities. Validate this against your registry version before sizing a TSP deployment.
- **Every replica shares one registry DID and its keys**, so all replicas draw from the same secret store.
- **The mediator** is a separate service with its own scaling and storage. Check its documentation for its storage and replica requirements (not covered by this portal). The registry needs a mediator that answers the `messaging/account/*` Trust Tasks: affinidi-messaging-mediator 0.31.0 or later.
- **Access control:** `ACL_MODE=ExplicitDeny` (public, any DID may send) or `ExplicitAllow` (private). Writers must be in `ADMIN_DIDS`; the authorities they may write under are in `ADMIN_AUTHORITIES`.
- **Health:** `GET /health` reports `registry`, `writes` (the mediator listener) and `tspRelationships`. Point the load balancer and alerts at it.
- **Failure points to review:** mediator down (DIDComm and TSP writes stop, HTTPS reads continue); storage down (everything stops); TSP relationship store full (new peers are refused and get no reply).

### Bootstrapping code in an app

This portal is a reference starting point. An app that talks to the registry needs these pieces, which map to files here:

| Step | What the app does | Where it is here |
|---|---|---|
| 1. Identity | Create or load an admin DID and its keys; add the DID to the registry's `ADMIN_DIDS` | `bridge/src/identity.rs`, `conf/user_config.json` (generated on first run) |
| 2. Mediator login | Authenticate to the mediator by signing its DID auth challenge; set the mediator ACL so the registry's replies are accepted | `bridge/src/main.rs` (Affinidi SDK: `affinidi-tdk`, `ATM`) |
| 3. Discovery | Resolve the registry's DID document and read its services (`TRQPRest`, `DIDCommMessaging`, `TSPTransport`) | `transports.mjs` |
| 4. Build and sign | Build a Trust Task document (`id`, `type`, `issuer`, `recipient`, `issuedAt`, `payload`) and sign it (`eddsa-jcs-2022`) | `bridge/src/trust_task.rs` (`TaskSigner`), `signed_document` in `main.rs` |
| 5. Send | HTTPS `POST /trust-tasks` for public queries; DIDComm or TSP through the mediator for signed operations | `server.mjs` adapters, `bridge/src/main.rs`, `bridge/src/tsp.rs` |
| 6. Receive | Match the reply by thread id, verify the sender, handle problem reports and `retryable` refusals | `bridge/src/trust_task.rs`, `bridge/src/tsp.rs` |
| 7. Retries | Reuse the document id so the registry deduplicates | `bridge/src/tsp.rs` (`exchange`) |

The crypto, DID auth, DIDComm and TSP are done by the Affinidi SDK crates (`affinidi-tdk` with the `tsp` feature, `trust-tasks-rs`, `trust-tasks-didcomm`, `trust-tasks-tsp`), in Rust. The Node backend has no SDK; it only uses HTTPS.

**Using your own libraries instead:** compare them against steps 1 to 7: DID methods and key types, DID auth against the mediator, DIDComm packing, TSP sealing and relationship handling, `eddsa-jcs-2022` signing, and `trust-tasks` envelope handling. Anything missing is a gap to close or to cover by running the bridge as a sidecar (JSON lines over stdin and stdout).

## Configuration

| Variable | Meaning |
|---|---|
| `PORT` | Listen port, default 3100 |
| `TRUST_REGISTRY_URL`, `TRUST_REGISTRY_DID` | Registry endpoint and DID (its DID document is used for discovery) |
| `MEDIATOR_DID` | Mediator used by DIDComm and TSP |
| `TRANSPORT_PREFERENCE` | `https`, `didcomm` or `tsp`; used when a request names no transport. Default `didcomm` |
| `BRIDGE_BIN` | Bridge binary path |

## Tests

- `npm test`: unit tests for transport selection and discovery fallback.
- `TSP_INTEGRATION=1 node --test test/integration.tsp.test.mjs`: needs a running portal and a TSP-enabled registry and mediator; queries, then puts, lists and deletes a record over TSP.
