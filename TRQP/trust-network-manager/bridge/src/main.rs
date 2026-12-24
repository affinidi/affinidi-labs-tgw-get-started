//! A stdio bridge that lets the trust-network-manager web app send signed Trust Tasks to
//! the registry over DIDComm, as its own admin identity.
//!
//! Protocol, one JSON object per line. Protocol lines on stdout start with `@@`.
//!
//! Out: `@@{"event":"ready", ...}` once connected, then one `@@{"id", "ok", ...}`
//! per request.
//! In:  `{"id": "...", "type": "<Trust Task type URI>", "payload": {...}}`.
//!
//! The bridge adds `id`, `issuer`, `recipient` and `issuedAt`, signs the
//! document with the admin's authentication key, sends it through the mediator
//! and waits for the reply to it. Requests are served one at a time.

mod identity;
mod trust_task;
mod trace;
mod tsp;

use anyhow::{Result, anyhow};
use std::{sync::Arc, time::Duration};

use affinidi_tdk::{
    TDK,
    common::{config::TDKConfig, profiles::TDKProfile},
    didcomm::Message,
    messaging::{ATM, profiles::ATMProfile},
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, BufReader};
use trust_tasks_didcomm::ENVELOPE_TYPE;
use uuid::Uuid;

use identity::{UserConfig, load_user_config};
use trace::Trace;
use trust_task::{Reply, TaskSigner, await_message, await_reply};

const REPLY_TIMEOUT: Duration = Duration::from_secs(30);

fn emit(value: &Value) {
    println!("@@{value}");
}

/// Build the Trust Task for `request` and sign it as the admin.
async fn signed_document(
    signer: &TaskSigner,
    registry_did: &str,
    did: &str,
    request: &Value,
) -> Result<(String, Value)> {
    let type_uri = request
        .get("type")
        .and_then(Value::as_str)
        .ok_or_else(|| anyhow!("`type` is required"))?;
    let doc_id = format!("urn:uuid:{}", Uuid::new_v4());
    let doc = json!({
        "id": doc_id,
        "type": type_uri,
        "issuer": did,
        "recipient": registry_did,
        "issuedAt": serde_json::to_value(trust_tasks_rs::issued_at_now())?,
        "payload": request.get("payload").cloned().unwrap_or_else(|| json!({})),
    });
    let body = signer.sign(&doc).await.map_err(|e| anyhow!("{e}"))?;
    Ok((doc_id, body))
}

async fn send_tsp(
    atm: &ATM,
    profile: &Arc<ATMProfile>,
    signer: &TaskSigner,
    registry_did: &str,
    did: &str,
    request: &Value,
    trace: &mut Trace,
) -> Result<(Value, Reply, u32)> {
    let (doc_id, body) = signed_document(signer, registry_did, did, request).await?;
    trace.step(format!("signed Trust Task {doc_id} as {did} (eddsa-jcs-2022)"));
    let (reply, attempts) = tsp::exchange(atm, profile, registry_did, &doc_id, &body, trace).await?;
    Ok((body, reply, attempts))
}

async fn send(
    atm: &ATM,
    profile: &Arc<ATMProfile>,
    signer: &TaskSigner,
    registry_did: &str,
    did: &str,
    request: &Value,
    trace: &mut Trace,
) -> Result<(Value, Reply)> {
    let (doc_id, body) = signed_document(signer, registry_did, did, request).await?;
    trace.step(format!("signed Trust Task {doc_id} as {did} (eddsa-jcs-2022)"));

    let message_id = Uuid::new_v4().to_string();
    let message = Message::build(message_id.clone(), ENVELOPE_TYPE.to_string(), body.clone())
        .from(did.to_string())
        .to(registry_did.to_string())
        .thid(doc_id.clone())
        .finalize();
    let packed = atm
        .pack_encrypted(&message, registry_did, Some(did), Some(did))
        .await?;
    trace.step("encrypted (authcrypt) DIDComm message for the registry");
    let mediator = profile
        .to_tdk_profile()
        .mediator
        .clone()
        .ok_or_else(|| anyhow!("missing mediator"))?;
    atm.forward_and_send_message(
        profile,
        false,
        &packed.0,
        Some(&message_id),
        &mediator,
        registry_did,
        None,
        None,
        false,
    )
    .await?;
    trace.step("wrapped in a forward envelope and sent via the mediator");
    let reply = await_reply(atm, profile, &doc_id, REPLY_TIMEOUT)
        .await
        .map_err(|e| anyhow!("{e}"))?;
    trace.step("received reply via the mediator, matched by thread id");
    Ok((body, reply))
}

/// A plain, unsigned DIDComm message (a `trqp/1.0` query): authcrypted and
/// sent through the mediator, not wrapped in a Trust Task.
async fn send_plain(
    atm: &ATM,
    profile: &Arc<ATMProfile>,
    registry_did: &str,
    did: &str,
    request: &Value,
    trace: &mut Trace,
) -> Result<(Value, Value)> {
    let type_uri = request
        .get("type")
        .and_then(Value::as_str)
        .ok_or_else(|| anyhow!("`type` is required"))?;
    let message_id = Uuid::new_v4().to_string();
    let message = Message::build(
        message_id.clone(),
        type_uri.to_string(),
        request.get("payload").cloned().unwrap_or_else(|| json!({})),
    )
    .from(did.to_string())
    .to(registry_did.to_string())
    .thid(message_id.clone())
    .finalize();
    let sent = serde_json::to_value(&message)?;
    let packed = atm
        .pack_encrypted(&message, registry_did, Some(did), Some(did))
        .await?;
    trace.step("encrypted (authcrypt) unsigned trqp/1.0 message for the registry");
    let mediator = profile
        .to_tdk_profile()
        .mediator
        .clone()
        .ok_or_else(|| anyhow!("missing mediator"))?;
    atm.forward_and_send_message(
        profile,
        false,
        &packed.0,
        Some(&message_id),
        &mediator,
        registry_did,
        None,
        None,
        false,
    )
    .await?;
    trace.step("wrapped in a forward envelope and sent via the mediator");
    let reply = await_message(atm, profile, &message_id, REPLY_TIMEOUT)
        .await
        .map_err(|e| anyhow!("{e}"))?;
    trace.step("received reply via the mediator, matched by thread id");
    Ok((sent, reply))
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let registry_did = std::env::var("TRUST_REGISTRY_DID")
        .map_err(|_| anyhow!("TRUST_REGISTRY_DID is not set"))?;
    let mediator_did =
        std::env::var("MEDIATOR_DID").map_err(|_| anyhow!("MEDIATOR_DID is not set"))?;

    let configs = match load_user_config(&mediator_did).map_err(|e| anyhow!("{e}"))? {
        UserConfig::Loaded(configs) => configs,
        UserConfig::Generated { did, path } => {
            emit(&json!({
                "event": "identity-generated",
                "did": did,
                "path": path.display().to_string(),
                "message": "Add this DID to the registry's ADMIN_DIDS, restart the registry, then start the manager again."
            }));
            std::process::exit(2);
        }
    };
    let (did, config) = configs
        .into_iter()
        .next()
        .ok_or_else(|| anyhow!("the user config holds no identity"))?;
    let signer = TaskSigner::choose(&did, &config.secrets).map_err(|e| anyhow!(e))?;

    let profile = TDKProfile::new(&config.alias, &did, Some(&*mediator_did), config.secrets.clone());
    let tdk = TDK::new(TDKConfig::builder().with_load_environment(false).build()?, None).await?;
    tdk.add_profile(&profile).await;
    let atm = tdk.atm.clone().ok_or_else(|| anyhow!("no ATM client"))?;
    let profile = atm
        .profile_add(&ATMProfile::from_tdk_profile(&atm, &profile).await?, true)
        .await?;

    // The registry answers through the mediator, so the admin's mediator
    // account must accept it: public mode (anyone not on the deny list).
    {
        use affinidi_tdk::messaging::tasks::messaging::account::update::v0_2::{
            MediatorAcl, MediatorAclAccessListMode,
        };
        let acl: MediatorAcl = MediatorAcl::builder()
            .access_list_mode(Some(MediatorAclAccessListMode::ExplicitDeny))
            .try_into()
            .map_err(|e| anyhow!("{e}"))?;
        atm.trust_tasks()
            .account_update(&profile, None, None, Some(acl), None)
            .await?;
    }

    emit(&json!({
        "event": "ready",
        "adminDid": did,
        "registryDid": registry_did,
        "mediatorDid": mediator_did,
        "signedWith": signer.verification_method(),
        "suite": signer.suite().to_string(),
    }));

    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    while let Some(line) = lines.next_line().await? {
        if line.trim().is_empty() {
            continue;
        }
        let request: Value = match serde_json::from_str(&line) {
            Ok(request) => request,
            Err(e) => {
                emit(&json!({"id": null, "ok": false, "error": format!("bad request line: {e}")}));
                continue;
            }
        };
        let id = request.get("id").cloned().unwrap_or(Value::Null);
        let mut trace = Trace::new();
        if request.get("proto").and_then(Value::as_str) == Some("tsp") {
            match send_tsp(&atm, &profile, &signer, &registry_did, &did, &request, &mut trace).await {
                Ok((sent, Reply::Response(reply), attempts)) => {
                    emit(&json!({"id": id, "trace": trace.to_value(), "ok": true, "request": sent, "reply": reply, "attempts": attempts}));
                }
                Ok((sent, Reply::Error { code, document }, attempts)) => {
                    emit(&json!({"id": id, "trace": trace.to_value(), "ok": false, "request": sent, "reply": document, "error": code, "attempts": attempts}));
                }
                Err(e) => emit(&json!({"id": id, "trace": trace.to_value(), "ok": false, "error": e.to_string()})),
            }
            continue;
        }
        if request.get("plain").and_then(Value::as_bool) == Some(true) {
            match send_plain(&atm, &profile, &registry_did, &did, &request, &mut trace).await {
                Ok((sent, reply)) => {
                    let problem = reply
                        .get("type")
                        .and_then(Value::as_str)
                        .is_some_and(|t| t.contains("report-problem"));
                    let error = problem.then(|| {
                        reply["body"]["code"].as_str().unwrap_or("problem-report").to_string()
                    });
                    emit(&json!({"id": id, "trace": trace.to_value(), "ok": !problem, "request": sent, "reply": reply, "error": error}));
                }
                Err(e) => emit(&json!({"id": id, "trace": trace.to_value(), "ok": false, "error": e.to_string()})),
            }
            continue;
        }
        match send(&atm, &profile, &signer, &registry_did, &did, &request, &mut trace).await {
            Ok((sent, Reply::Response(reply))) => {
                emit(&json!({"id": id, "trace": trace.to_value(), "ok": true, "request": sent, "reply": reply}));
            }
            Ok((sent, Reply::Error { code, document })) => {
                emit(&json!({"id": id, "trace": trace.to_value(), "ok": false, "request": sent, "reply": document, "error": code}));
            }
            Err(e) => emit(&json!({"id": id, "trace": trace.to_value(), "ok": false, "error": e.to_string()})),
        }
    }
    Ok(())
}
