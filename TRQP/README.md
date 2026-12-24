# TRQP: Managing Trust with Trust Tasks

Agents and organizations constantly need to answer one question before they act: **"Should I trust this party to do this thing?"** Is this issuer authorized to issue employee credentials? Does our community recognize that other community? Is this agent allowed to call that tool?

The **Trust Registry Query Protocol (TRQP)** is the standard way to ask that question. But asking is only half of the story. Someone has to **put the answers there**, keep them current, and revoke them, and every one of those changes must be authenticated, authorized and verifiable.

This folder is about that other half: **how trust is managed**, not only queried.

> **Note:** These are learning and evaluation samples, not production implementations.

---

## Why a Trust Network Manager?

It is easy to read a Trust Registry as "a database you query". In practice, trust is a **network**: issuers, authorities, communities and registries that recognize each other, with records that change over time. Managing that network raises questions a plain query API does not answer:

| Question | What this lab shows |
|---|---|
| Who may change trust records? | Only a DID listed as an admin, for the authorities it is allowed to act for |
| How does the registry know a change is genuine? | Every write is a **signed Trust Task**, verified by the registry, and the registry signs its reply |
| How do the parties reach each other without opening inbound ports? | Messages travel through a **mediator** over **DIDComm** or **TSP**; the registry connects out to collect them |
| How does a client know which channels a registry supports? | It reads the registry's **`did:web` DID document**, which advertises its services |
| What happens if a message is lost or refused? | The same signed document is resent with the same id, so the registry handles it only once |
| Can I see what actually goes over the wire? | A **wire inspector** shows each request, reply and handshake step |

The [Trust Network Manager](trust-network-manager/) is a working example of all of the above. It happens to use a Trust Registry as the system that holds trust, but **the pattern is the point**: a signed, typed request over a secure, mediated channel, with a signed reply. The same pattern applies to any trust operation between parties.

---

## The stack

```
                 +--------------------------------------------------+
  What you ask   |  TRQP            authorization / recognition     |
                 +--------------------------------------------------+
  How it is      |  Trust Tasks     typed, versioned, signed        |
  packaged       |                  documents (id, type, issuer,    |
                 |                  recipient, payload, proof)      |
                 +--------------------------------------------------+
  How it         |  HTTPS           anonymous, public reads only    |
  travels        |  DIDComm         encrypted, via a mediator       |
                 |  TSP             sealed, via a mediator          |
                 +--------------------------------------------------+
  Who holds it   |  Trust Registry  stores records, signs replies   |
                 |  Mediator        relays DIDComm and TSP          |
                 +--------------------------------------------------+
```

- **TRQP** defines the questions: *is entity X authorized by authority Y to do action Z on resource R?* (authorization) and *does authority Y recognize authority X?* (recognition).
- **Trust Tasks** ([trusttasks.org](https://trusttasks.org/), a Trust Over IP specification) define the envelope. A Trust Task names its type and version (for example `registry/record/put`), who sent it, who it is for and when, and carries a proof. Queries, record writes and even mediator account settings are all Trust Tasks, so one signing and verification model covers all of them.
- **DIDComm** and **TSP (Trust Spanning Protocol)** carry Trust Tasks securely between DIDs, through a mediator. **HTTPS** is offered for anonymous public reads only.

---

## What we use

Everything here runs on open-source components. You host them yourself; nothing in this folder depends on a hosted service.

| Component | Role | Source |
|---|---|---|
| Trust Registry | Holds trust records; answers TRQP; accepts signed Trust Tasks over HTTPS, DIDComm and TSP | [affinidi-trust-registry-rs](https://github.com/affinidi/affinidi-trust-registry-rs) |
| Mediator | Relays DIDComm and TSP messages between the manager and the registry; neither side needs an inbound port for messaging | [affinidi-messaging-mediator](https://github.com/affinidi/affinidi-messaging-mediator) |
| Trust Tasks libraries | Build, sign and verify Trust Task documents; DIDComm and TSP bindings | [trust-tasks-rs](https://github.com/trustoverip/dtgwg-trust-tasks-tf) |
| DID, DIDComm and TSP SDK | DIDs and keys, mediator login, DIDComm packing, TSP sealing | [affinidi-tdk-rs](https://github.com/affinidi/affinidi-tdk-rs) |

---

## How it relates to Agent Gateway

Agent Gateway can **consult** a Trust Registry to validate agents and issuers before it lets traffic through (see the [Trust Registry guide](../feature-guide/trust-registry-guide.md)). That is the *read* side.

This folder covers the *write* side: how the records the gateway relies on are created, updated and removed, by whom, and over which channels. Together they give the full loop:

```
  Trust Network Manager --(signed Trust Task)--> Trust Registry <--(TRQP query)-- Agent Gateway / any verifier
      publish, update,                            holds the                         "may this agent
      revoke trust                                 trust records                      do this?"
```

---

## Labs in this folder

| Lab | What it is |
|---|---|
| [trust-network-manager](trust-network-manager/) | Web app to query a Trust Registry over HTTPS, DIDComm and TSP, and to publish, edit, delete and list trust records with signed Trust Tasks. Includes a wire inspector, transport discovery, and a guide to hosting the registry and mediator. |

---

## Where this can go next

The manager shows one admin managing one registry. The same building blocks extend to wider trust networks, for example:

- **Several registries** recognizing each other, so trust established in one community is honored in another
- **Delegated administration**, where each authority manages its own records under its own DID
- **Other Trust Task types** beyond registry records, carried over the same signed, mediated channels
- **Your own client**: the manager's README maps each step (identity, mediator login, discovery, signing, sending, retries) to code you can reuse or replace with your own libraries
