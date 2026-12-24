# Changelog

## Unreleased

### Added
- TSP (Trust Spanning Protocol) transport alongside HTTPS and DIDComm: Trust Tasks sealed in TSP Direct messages via the mediator relay (`bridge/src/tsp.rs`).
- Discovery from the registry DID document (`TRQPRest`, `DIDCommMessaging`, `TSPTransport`) with fallback from the preferred to the next advertised transport (`transports.mjs`, `TRANSPORT_PREFERENCE`).
- Retry on refused or throttled TSP relationships and on `retryable` refusals, reusing the Trust Task document id.
- Unit tests (`npm test`) and an opt-in TSP integration test.
- Handshake trace pane in the wire inspector (signing, encryption/sealing, TSP relationship, retries, reply matching).

- README setup guide (mediator, registry, admin DID and authorities, manager), plus hosting and bootstrapping notes.

### Changed
- Backend routes every Trust Task operation through one `dispatch()` with per-transport adapters.
- UI gates record management by capability; Plain TRQP is disabled for TSP.
