import { useEffect, useState } from "react";
import { ApiError } from "./campaign-api";

type Connection = "connecting" | "live" | "polling" | "offline" | "unavailable";
type Listener = (connection: Connection, refresh: boolean) => void;

const listeners = new Set<Listener>();
let status: Connection = "connecting";
let stopUpdates: (() => void) | undefined;

function connect() {
  let source: EventSource | undefined;
  let watchdog: number | undefined;
  let poll: number | undefined;
  let reopen: number | undefined;

  function notify(connection: Connection, refresh = false) {
    status = connection;
    for (const listener of listeners) listener(connection, refresh);
  }

  function closeStream() {
    source?.close();
    source = undefined;
    window.clearTimeout(watchdog);
  }

  function stopPolling() {
    window.clearInterval(poll);
    poll = undefined;
    window.clearTimeout(reopen);
  }

  function polling() {
    closeStream();
    if (poll === undefined) {
      poll = window.setInterval(() => {
        notify("polling", true);
      }, 5000);
      notify("polling", true);
    }
    window.clearTimeout(reopen);
    if (typeof EventSource !== "undefined") reopen = window.setTimeout(openStream, 30000);
  }

  function offline() {
    closeStream();
    stopPolling();
    notify("offline");
  }

  function openStream() {
    closeStream();
    if (!navigator.onLine) {
      offline();
      return;
    }
    if (typeof EventSource === "undefined") {
      polling();
      return;
    }
    const stream = new EventSource("/api/live-events");
    source = stream;
    watchdog = window.setTimeout(polling, 5000);
    stream.onmessage = () => {
      if (source !== stream) return;
      stopPolling();
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(polling, 35000);
      // Each resource has its own revision. The shared stream only signals a change.
      notify("live", true);
    };
    stream.onerror = () => {
      if (source === stream) polling();
    };
  }

  openStream();
  window.addEventListener("online", openStream);
  window.addEventListener("offline", offline);
  window.addEventListener("character-session-change", openStream);
  return () => {
    closeStream();
    stopPolling();
    window.removeEventListener("online", openStream);
    window.removeEventListener("offline", offline);
    window.removeEventListener("character-session-change", openStream);
  };
}

function watch(listener: Listener) {
  listeners.add(listener);
  listener(status, true);
  stopUpdates ??= connect();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopUpdates?.();
      stopUpdates = undefined;
      status = "connecting";
    }
  };
}

export function useCampaignUpdates<T extends { revision: number }>(
  path: string | undefined,
  revision: number,
  load: (signal: AbortSignal) => Promise<T>,
) {
  const [snapshot, setSnapshot] = useState<{ path: string; data: T }>();
  const [connection, setConnection] = useState<Connection>("connecting");

  useEffect(() => {
    if (!path) return;
    const lifetime = new AbortController();
    const disposed = () => lifetime.signal.aborted;
    let observed = revision;
    let running = false;
    let queued = false;
    let available = true;

    async function refresh(resource: string) {
      if (disposed() || !navigator.onLine || !available) return;
      if (running) {
        queued = true;
        return;
      }
      running = true;
      try {
        const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(4500)]);
        const data = await load(signal);
        if (disposed()) return;
        setConnection(status);
        if (data.revision > observed) {
          observed = data.revision;
          setSnapshot((current) =>
            current?.path === resource && current.data.revision >= data.revision
              ? current
              : { path: resource, data },
          );
        }
      } catch (cause) {
        if (disposed()) return;
        available = !(cause instanceof ApiError && [401, 403, 404].includes(cause.status));
        setConnection(available ? "offline" : "unavailable");
      } finally {
        running = false;
        if (queued) {
          queued = false;
          void refresh(resource);
        }
      }
    }

    const unwatch = watch((state, changed) => {
      if (!available) return;
      if (state === "offline") setConnection(state);
      if (changed) void refresh(path);
    });
    return () => {
      lifetime.abort();
      unwatch();
    };
  }, [path, revision, load]);

  return { latest: snapshot?.path === path ? snapshot?.data : undefined, connection };
}
