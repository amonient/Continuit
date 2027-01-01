//! Gets a newer version and puts it in place of this one, when the author asks.

use crate::projects::Failure;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Error, UpdaterExt};

/// Stops the download that is going on. Whoever takes it out decides: either
/// the author has stopped the update, or it can no longer be stopped.
#[derive(Default)]
pub struct Updating(Mutex<Option<Box<dyn FnOnce() + Send>>>);

impl Updating {
    fn set(&self, stop: Option<Box<dyn FnOnce() + Send>>) -> Option<Box<dyn FnOnce() + Send>> {
        let mut now = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        std::mem::replace(&mut now, stop)
    }
}

/// Downloads the newest version, checks that it is genuine, and opens it in
/// place of this one. Reports how much is there, in percent. Gives `false` when
/// the author stopped it.
#[tauri::command]
pub async fn update(
    app: AppHandle,
    updating: State<'_, Updating>,
    progress: Channel<u64>,
) -> Result<bool, Failure> {
    let handle = app.clone();
    let task = tauri::async_runtime::spawn(async move {
        let updater = handle.updater_builder().timeout(Duration::from_secs(20));
        let Some(mut update) = updater.build()?.check().await? else {
            return Err(Error::ReleaseNotFound);
        };
        // That was for the question. A download takes as long as it takes.
        update.timeout = None;
        let (mut done, mut told) = (0, 0);
        let on_chunk = |chunk: usize, size: Option<u64>| {
            done += chunk as u64;
            let percent = done * 100 / size.filter(|size| *size > 0).unwrap_or(u64::MAX);
            if percent > told {
                told = percent;
                let _ = progress.send(percent.min(100));
            }
        };
        // This also checks the signature.
        let file = update.download(on_chunk, || ()).await?;
        Ok((update, file))
    });
    let stop = task.inner().abort_handle();
    updating.set(Some(Box::new(move || stop.abort())));
    let result = task.await;
    if updating.set(None).is_none() {
        return Ok(false);
    }
    let (update, file) = result
        .map_err(|error| Failure::new(format!("The update stopped: {error}")))?
        .map_err(explain)?;
    // On Windows the installer takes over here, and opens the new version.
    update.install(file).map_err(explain)?;
    app.restart()
}

#[tauri::command]
pub fn stop_update(updating: State<Updating>) {
    if let Some(stop) = updating.set(None) {
        stop();
    }
}

fn explain(error: Error) -> Failure {
    Failure::new(match error {
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::SignedVersionMismatch { .. }
        | Error::MissingSignedVersion => {
            "What was downloaded is not the genuine update, so it was not installed.".into()
        }
        Error::ReleaseNotFound
        | Error::TargetNotFound(_)
        | Error::TargetsNotFound(_)
        | Error::UnsupportedArch
        | Error::UnsupportedOs => "This version cannot be installed from here.".into(),
        Error::Reqwest(_) | Error::Network(_) => {
            "The update could not be downloaded. Check your internet connection.".into()
        }
        Error::AuthenticationFailed => "Your system did not allow the update.".into(),
        other => format!("The update could not be installed: {other}"),
    })
}
