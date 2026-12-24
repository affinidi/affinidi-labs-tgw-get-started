//! Per-request step log, returned to the manager so the wire inspector can show
//! the handshakes around one operation.

use serde_json::{Value, json};
use std::time::Instant;

pub struct Trace {
    start: Instant,
    steps: Vec<Value>,
}

impl Trace {
    pub fn new() -> Self {
        Self { start: Instant::now(), steps: Vec::new() }
    }

    pub fn step(&mut self, what: impl Into<String>) {
        self.steps.push(json!({"ms": self.start.elapsed().as_millis() as u64, "step": what.into()}));
    }

    pub fn to_value(&self) -> Value {
        Value::Array(self.steps.clone())
    }
}
