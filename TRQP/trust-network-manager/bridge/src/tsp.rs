//! TSP binding: the `trust-tasks-tsp` envelope `{type, document}` sealed in a
//! TSP `Direct` message and delivered through the mediator's TSP relay. TSP
//! frames share the mediator websocket with DIDComm; all TSP crypto and
//! relationship state is the SDK's `atm.tsp()`.
//!
//! Retries reuse the signed document, so its id is stable and the registry
//! dedups on it. Both a retryable refusal and a silent timeout (the registry
//! drops frames from a peer it has no relationship with, and refuses new
//! relationships when full or throttled) are retried by the sender.

use std::{sync::Arc, time::Duration};

use affinidi_tdk::messaging::{
    ATM,
    profiles::ATMProfile,
    protocols::{
        message_pickup::InboundFrame,
        tsp::{ControlMessage, InboundTsp, SendReadiness},
    },
};
use anyhow::{Result, anyhow};
use serde_json::{Value, json};
use tokio::time::Instant;
use trust_tasks_tsp::ENVELOPE_TYPE;

use crate::{
    trace::Trace,
    trust_task::{Reply, classify},
};

/// How long each attempt waits for the registry's reply.
pub const ATTEMPT_TIMEOUT: Duration = Duration::from_secs(20);
pub const MAX_ATTEMPTS: u32 = 3;

/// Frame a document in the `trust-tasks-tsp` binding envelope.
pub fn build_envelope(document: &Value) -> Result<Vec<u8>> {
    Ok(serde_json::to_vec(&json!({ "type": ENVELOPE_TYPE, "document": document }))?)
}

/// Parse an envelope into its document. Rejects a wrong or missing type.
pub fn parse_envelope(payload: &[u8]) -> Result<Value, String> {
    let envelope: Value =
        serde_json::from_slice(payload).map_err(|e| format!("invalid TSP envelope JSON: {e}"))?;
    match envelope.get("type").and_then(Value::as_str) {
        Some(t) if t == ENVELOPE_TYPE => {}
        other => return Err(format!("unexpected TSP envelope type: {other:?}")),
    }
    envelope
        .get("document")
        .cloned()
        .ok_or_else(|| "TSP envelope missing `document`".to_string())
}

/// Whether a reply document is a refusal the sender may retry.
pub fn is_retryable(reply: &Reply) -> bool {
    match reply {
        Reply::Error { document, .. } => document
            .pointer("/payload/retryable")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        Reply::Response(_) => false,
    }
}

/// A reply completes the exchange only if TSP verified its sender as the
/// registry and it answers our document.
fn answers(document: &Value, doc_id: &str) -> bool {
    document.get("threadId").and_then(Value::as_str) == Some(doc_id)
}

/// Form the relationship on first contact (the invite carries our mediator so
/// the registry can route back). The payload follows the invite (§3.6).
async fn ensure_relationship(
    atm: &ATM,
    profile: &Arc<ATMProfile>,
    registry_did: &str,
    trace: &mut Trace,
) -> Result<()> {
    let tsp = atm.tsp();
    if tsp.send_readiness(profile, registry_did).await? == SendReadiness::Reestablish {
        trace.step("TSP relationship missing: sending relationship invite via mediator");
        tsp.form_relationship_routed(profile, registry_did)
            .await
            .map_err(|e| anyhow!("TSP relationship with the registry was refused: {e}"))?;
        trace.step("TSP relationship formed with the registry");
    } else {
        trace.step("TSP relationship already established");
    }
    Ok(())
}

/// Wait for the registry's reply to `doc_id`. Control frames (the accept of
/// our invite) are recorded; anything else is ignored.
async fn await_reply(
    atm: &ATM,
    profile: &Arc<ATMProfile>,
    registry_did: &str,
    doc_id: &str,
    timeout: Duration,
    trace: &mut Trace,
) -> Result<Option<Value>> {
    let deadline = Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Ok(None);
        }
        let frame = atm
            .message_pickup()
            .live_stream_next_frame(profile, Some(remaining), true)
            .await?;
        let Some(InboundFrame::Tsp(packed)) = frame else { continue };
        let Ok(qb2) = atm.tsp().decode(&packed) else { continue };
        match atm.tsp().unpack_message(profile, &qb2).await {
            Ok(InboundTsp::Application { payload, sender }) if sender == registry_did => {
                if let Ok(document) = parse_envelope(&payload)
                    && answers(&document, doc_id)
                {
                    trace.step("received TSP reply: sender verified as the registry, matched by document id");
                    return Ok(Some(document));
                }
            }
            Ok(InboundTsp::UpperLayerControl { payload, sender }) => {
                if let Ok(control) = ControlMessage::decode(&payload) {
                    let _ = atm.tsp().record_incoming_control(profile, &sender, &control).await;
                    trace.step("received TSP control frame from the registry (relationship accept)");
                }
            }
            _ => {}
        }
    }
}

/// Send the signed `document` to the registry over TSP and return its reply,
/// plus how many attempts it took.
pub async fn exchange(
    atm: &ATM,
    profile: &Arc<ATMProfile>,
    registry_did: &str,
    doc_id: &str,
    document: &Value,
    trace: &mut Trace,
) -> Result<(Reply, u32)> {
    let envelope = build_envelope(document)?;
    trace.step("wrapped signed Trust Task in the trust-tasks-tsp envelope");
    for attempt in 1..=MAX_ATTEMPTS {
        trace.step(format!("attempt {attempt}/{MAX_ATTEMPTS}"));
        ensure_relationship(atm, profile, registry_did, trace).await?;
        atm.tsp()
            .send_to_peer(profile, registry_did, &envelope)
            .await
            .map_err(|e| anyhow!("TSP send failed: {e}"))?;
        trace.step("sealed in a TSP Direct message and sent via the mediator relay");
        let last = attempt == MAX_ATTEMPTS;
        match await_reply(atm, profile, registry_did, doc_id, ATTEMPT_TIMEOUT, trace).await? {
            Some(document) => {
                let reply = classify(document);
                if is_retryable(&reply) && !last {
                    trace.step(format!("registry refused with retryable: backing off {}s, resending the same document id", backoff(attempt).as_secs()));
                    tokio::time::sleep(backoff(attempt)).await;
                    continue;
                }
                return Ok((reply, attempt));
            }
            None if !last => {
                trace.step(format!("no reply in {}s: resetting relationship, backing off {}s", ATTEMPT_TIMEOUT.as_secs(), backoff(attempt).as_secs()));
                // The registry drops frames from a peer whose relationship it
                // lost, and answers a refused relationship with silence.
                atm.tsp().reset_relationship(profile, registry_did).await?;
                tokio::time::sleep(backoff(attempt)).await;
            }
            None => {
                return Err(anyhow!(
                    "no reply over TSP after {MAX_ATTEMPTS} attempts. The registry may have refused or \
                     throttled the relationship (TR_TSP_MAX_RELATIONSHIPS, new relationships per minute); \
                     retry shortly"
                ));
            }
        }
    }
    unreachable!("the loop returns on its last attempt")
}

fn backoff(attempt: u32) -> Duration {
    Duration::from_secs(2u64.pow(attempt))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn envelope_round_trips() {
        let doc = json!({"id": "urn:uuid:1", "type": "t"});
        let bytes = build_envelope(&doc).unwrap();
        assert_eq!(parse_envelope(&bytes).unwrap(), doc);
    }

    #[test]
    fn wrong_envelope_type_is_rejected() {
        let bytes = serde_json::to_vec(&json!({"type": "https://example.org/other", "document": {}})).unwrap();
        assert!(parse_envelope(&bytes).is_err());
        assert!(parse_envelope(b"not json").is_err());
        assert!(parse_envelope(&serde_json::to_vec(&json!({"type": ENVELOPE_TYPE})).unwrap()).is_err());
    }

    #[test]
    fn reply_must_answer_our_document() {
        let doc = json!({"threadId": "urn:uuid:1"});
        assert!(answers(&doc, "urn:uuid:1"));
        assert!(!answers(&doc, "urn:uuid:2"));
    }

    #[test]
    fn only_retryable_refusals_retry() {
        let retryable = Reply::Error { code: "unavailable".into(), document: json!({"payload": {"retryable": true}}) };
        let final_ = Reply::Error { code: "permissionDenied".into(), document: json!({"payload": {"retryable": false}}) };
        assert!(is_retryable(&retryable));
        assert!(!is_retryable(&final_));
        assert!(!is_retryable(&Reply::Response(json!({}))));
    }

    #[test]
    fn backoff_grows() {
        assert!(backoff(2) > backoff(1));
    }
}
