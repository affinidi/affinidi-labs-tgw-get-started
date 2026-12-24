//! The admin identity the bridge signs and authenticates as: a `did:peer:2`
//! kept in a JSON file, generated on first run.

use affinidi_tdk::{
    did_common::{DID, PeerCreateKey, PeerKeyPurpose, PeerService, PeerServiceEndpoint},
    secrets_resolver::secrets::Secret,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    env, fs,
    io::Write,
    path::{Path, PathBuf},
};

const DEFAULT_CONFIG_PATH: &str = "./conf/user_config.json";

#[derive(Default, Debug, Clone, Serialize, Deserialize)]
pub struct ServiceConfig {
    pub alias: String,
    pub secrets: Vec<Secret>,
}

pub enum UserConfig {
    Loaded(HashMap<String, ServiceConfig>),
    /// No file existed: a new admin was generated and saved. Its DID must be
    /// added to the registry's `ADMIN_DIDS` before it can manage records.
    Generated { did: String, path: PathBuf },
}

fn config_path() -> PathBuf {
    env::var("SERVICE_CONFIG_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(DEFAULT_CONFIG_PATH))
}

pub fn load_user_config(mediator_did: &str) -> Result<UserConfig, Box<dyn std::error::Error>> {
    let path = config_path();
    if path.exists() {
        let configs = serde_json::from_str(&fs::read_to_string(&path)?)?;
        return Ok(UserConfig::Loaded(configs));
    }
    let (did, secrets) = generate_admin(mediator_did)?;
    let mut configs = HashMap::new();
    configs.insert(
        did.clone(),
        ServiceConfig {
            alias: "SampleTRAdmin".to_string(),
            secrets,
        },
    );
    write_new_private(&path, &serde_json::to_string_pretty(&configs)?)?;
    Ok(UserConfig::Generated { did, path })
}

/// A `did:peer:2` with an Ed25519 signing key (`#key-1`) and an X25519
/// key-agreement key (`#key-2`), its DIDComm service pointing at the mediator.
fn generate_admin(mediator_did: &str) -> Result<(String, Vec<Secret>), Box<dyn std::error::Error>> {
    let mut signing = Secret::generate_ed25519(None, None);
    let mut agreement = Secret::generate_x25519(None, None)?;
    let keys = vec![
        PeerCreateKey::from_multibase(PeerKeyPurpose::Verification, signing.get_public_keymultibase()?),
        PeerCreateKey::from_multibase(PeerKeyPurpose::Encryption, agreement.get_public_keymultibase()?),
    ];
    let services = vec![PeerService {
        id: None,
        type_: "dm".into(),
        endpoint: PeerServiceEndpoint::Uri(mediator_did.to_string()),
    }];
    let (did, _) = DID::generate_peer(&keys, Some(&services))?;
    let did = did.to_string();
    signing.id = format!("{did}#key-1");
    agreement.id = format!("{did}#key-2");
    Ok((did, vec![signing, agreement]))
}

/// Create `path` with owner-only permissions; never replaces an existing file.
fn write_new_private(path: &Path, contents: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
        fs::create_dir_all(dir)?;
    }
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path)?;
    file.write_all(contents.as_bytes())?;
    file.write_all(b"\n")
}
