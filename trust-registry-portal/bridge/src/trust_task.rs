//! Signing a Trust Task and waiting for the registry's reply to it.

use std::{sync::Arc, time::Duration};

use affinidi_tdk::{
    messaging::{ATM, profiles::ATMProfile},
    secrets_resolver::secrets::{KeyType, Secret},
};
use serde_json::Value;
use tokio::time::Instant;
use trust_tasks_proof::affinidi::{CryptoSuite, SignOptions, sign_trust_task};
use trust_tasks_rs::{ErrorPayload, ErrorResponse, Payload, TrustTask};

/// The admin's signing key and the cryptosuite it signs under.
pub struct TaskSigner {
    secret: Secret,
    suite: CryptoSuite,
}

impl TaskSigner {
    /// The admin's first Ed25519 or P-256 key among `secrets`.
    pub fn choose(did: &str, secrets: &[Secret]) -> Result<Self, String> {
        secrets
            .iter()
            .filter(|s| s.id.split_once('#').is_some_and(|(id, _)| id == did))
            .find_map(|s| {
                let suite = match s.get_key_type() {
                    KeyType::Ed25519 => CryptoSuite::EddsaJcs2022,
                    KeyType::P256 => CryptoSuite::EcdsaJcs2019,
                    _ => return None,
                };
                Some(Self { secret: s.clone(), suite })
            })
            .ok_or_else(|| "the admin has no Ed25519 or P-256 key to sign with".to_string())
    }

    pub fn verification_method(&self) -> &str {
        &self.secret.id
    }

    pub fn suite(&self) -> CryptoSuite {
        self.suite
    }

    /// `doc`, signed for `proofPurpose` `authentication`.
    pub async fn sign(&self, doc: &Value) -> Result<Value, Box<dyn std::error::Error>> {
        Ok(sign_trust_task(
            doc,
            &self.secret,
            SignOptions::new()
                .with_cryptosuite(self.suite)
                .with_proof_purpose("authentication"),
        )
        .await?)
    }
}

/// How the registry answered a Trust Task.
pub enum Reply {
    Response(Value),
    Error { code: String, document: Value },
}

/// Wait up to `timeout` for the reply whose thread is `thread_id`; other
/// messages that arrive meanwhile are taken off the mediator and ignored.
pub async fn await_reply(
    atm: &ATM,
    profile: &Arc<ATMProfile>,
    thread_id: &str,
    timeout: Duration,
) -> Result<Reply, Box<dyn std::error::Error>> {
    let deadline = Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(format!("no reply to {thread_id} within {timeout:?}").into());
        }
        let Some((message, _)) = atm
            .message_pickup()
            .live_stream_next(profile, Some(remaining), true)
            .await?
        else {
            continue;
        };
        let body_thread = message.body.get("threadId").and_then(Value::as_str);
        if message.thid.as_deref() == Some(thread_id) || body_thread == Some(thread_id) {
            return Ok(classify(message.body));
        }
    }
}

/// Wait for any message on thread `thread_id` (plain protocols such as
/// `trqp/1.0`, including problem reports).
pub async fn await_message(
    atm: &ATM,
    profile: &Arc<ATMProfile>,
    thread_id: &str,
    timeout: Duration,
) -> Result<Value, Box<dyn std::error::Error>> {
    let deadline = Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(format!("no reply to {thread_id} within {timeout:?}").into());
        }
        let Some((message, _)) = atm
            .message_pickup()
            .live_stream_next(profile, Some(remaining), true)
            .await?
        else {
            continue;
        };
        if message.thid.as_deref() == Some(thread_id) || message.pthid.as_deref() == Some(thread_id) {
            return Ok(serde_json::to_value(&message)?);
        }
    }
}

pub fn classify(document: Value) -> Reply {
    let Ok(doc) = serde_json::from_value::<TrustTask<Value>>(document.clone()) else {
        return Reply::Error { code: "unexpected-document-type".into(), document };
    };
    if doc.type_uri.is_response() {
        return Reply::Response(document);
    }
    let code = if doc.type_uri.slug() == ErrorPayload::type_uri().slug() {
        serde_json::from_value::<ErrorResponse>(document.clone())
            .map(|e| e.payload.code.to_string())
            .unwrap_or_else(|_| "unknown".into())
    } else {
        "unexpected-document-type".into()
    };
    Reply::Error { code, document }
}
