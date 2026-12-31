//! Commands that take a whole project get it as one piece of JSON, which the
//! interface can put together much faster than the usual arguments.

use serde::de::DeserializeOwned;
use tauri::ipc::{InvokeBody, Request};

pub fn unpack<T: DeserializeOwned>(request: &Request) -> Result<T, String> {
    match request.body() {
        InvokeBody::Raw(bytes) => read(bytes),
        // How bytes arrive when the web view cannot send them as they are.
        InvokeBody::Json(list) => {
            let bytes: Vec<u8> = serde_json::from_value(list.clone()).map_err(|e| e.to_string())?;
            read(&bytes)
        }
    }
}

fn read<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, String> {
    serde_json::from_slice(bytes).map_err(|e| e.to_string())
}
