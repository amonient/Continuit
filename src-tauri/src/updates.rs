//! Gets a newer version and puts it in place of this one, when the author asks.

use crate::projects::Failure;
use reqwest::ClientBuilder;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Error, UpdaterExt};

/// How long to wait for the other side to say something.
const PATIENCE: Duration = Duration::from_secs(20);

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
        let updater = (handle.updater_builder())
            .timeout(PATIENCE)
            .configure_client(|client| impatient(client, PATIENCE));
        let Some(mut update) = updater.build()?.check().await? else {
            return Err(Error::ReleaseNotFound);
        };
        // That was for the question. A download takes as long as it takes, as
        // long as something comes in.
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

/// Gives `false` when it can no longer be stopped.
#[tauri::command]
pub fn stop_update(updating: State<Updating>) -> bool {
    let stop = updating.set(None);
    let is_stopped = stop.is_some();
    if let Some(stop) = stop {
        stop();
    }
    is_stopped
}

/// Gives up when nothing comes in for a while, however long the whole takes.
fn impatient(client: ClientBuilder, patience: Duration) -> ClientBuilder {
    client.connect_timeout(patience).read_timeout(patience)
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread::sleep;

    /// Sends ten bytes, one at a time. Gives what came of reading them.
    fn download(pause: Duration, patience: Duration) -> reqwest::Result<usize> {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", server.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut to, _) = server.accept().unwrap();
            let _ = to.read(&mut [0; 1000]);
            let _ = to.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n");
            for _ in 0..10 {
                sleep(pause);
                let _ = to.write_all(b"x");
            }
        });
        tauri::async_runtime::block_on(async {
            let client = impatient(ClientBuilder::new().no_proxy(), patience).build()?;
            Ok(client.get(address).send().await?.bytes().await?.len())
        })
    }

    #[test]
    fn a_download_that_stalls_is_given_up_and_a_slow_one_is_not() {
        // What the updater uses. Nothing here is encrypted, but it has to be there.
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        let (short, long) = (Duration::from_millis(100), Duration::from_secs(2));
        let error = download(long, Duration::from_millis(500)).unwrap_err();
        assert!(error.is_timeout(), "{error:?}");
        assert!(format!("{:?}", explain(error.into())).contains("could not be downloaded"));
        // Longer than the patience in all.
        assert_eq!(download(short, Duration::from_millis(500)).unwrap(), 10);
    }
}
