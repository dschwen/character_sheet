"use client";

import { useEffect, useRef, useState } from "react";
import { PasskeySettings } from "./passkey-settings";
import { z } from "zod";
import { campaignRequest } from "../lib/campaign-api";
import { clearCachedCharacters, type Account } from "../lib/character-library";

const security = z.object({
  enabled: z.boolean(),
  legacy: z.boolean(),
  passkeys: z.array(z.object({ id: z.string(), label: z.string(), created: z.number() })),
  sessions: z.array(z.object({ id: z.string(), expires: z.number(), current: z.boolean() })),
});
const path = "/api/security";
const load = async () => security.parse(await campaignRequest(path));

export function AccountSecurity({ account, close }: { account: Account; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<z.infer<typeof security>>();
  const [secret, setSecret] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    void load()
      .then(setStatus)
      .catch(() => {
        setMessage("Could not load account security.");
      });
  }, []);
  async function submit(action: string, fields: Record<string, unknown> = {}) {
    setBusy(true);
    setMessage("");
    try {
      const result = await campaignRequest(path, { action, expectedViewer: account.id, ...fields });
      if (action === "begin") {
        setSecret(z.object({ secret: z.string() }).parse(result).secret);
      } else {
        setSecret("");
        setStatus(await load());
        setMessage("Account security updated.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update security.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      className="form-dialog security-dialog"
      ref={dialog}
      aria-labelledby="security-heading"
      onClose={close}
    >
      <header>
        <h2 id="security-heading">Account security</h2>
        <button className="button secondary" aria-label="Close account security" onClick={close}>
          ×
        </button>
      </header>
      {status && (
        <>
          <PasskeySettings
            accountId={account.id}
            legacy={status.legacy}
            enabled={status.enabled}
            passkeys={status.passkeys}
            refresh={async () => {
              setStatus(await load());
            }}
          />
          <h3>Authenticator app</h3>
          <p>
            {status.enabled
              ? "Enabled. Use a fresh code when signing in or resetting your password."
              : "Add a six-digit code to your sign-in. If you lose your device, the server operator can help you recover access."}
          </p>
          <form
            key={String(status.enabled)}
            onSubmit={(event) => {
              event.preventDefault();
              void submit(
                status.enabled ? "disable" : secret ? "enable" : "begin",
                Object.fromEntries(new FormData(event.currentTarget)),
              );
            }}
          >
            <label>
              {status.legacy ? "Current access key" : "Current password"}
              <input
                type="password"
                autoComplete="current-password"
                name={status.legacy ? "key" : "password"}
                required
              />
            </label>
            {secret && (
              <p>
                Enter this setup key in your authenticator app for {account.name} within 10 minutes.
                Keep it private.
                <code>{secret}</code>
              </p>
            )}
            {(status.enabled || secret) && (
              <label>
                Authenticator code
                <input
                  name="otp"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  required
                />
              </label>
            )}
            <button className="button primary" disabled={busy}>
              {status.enabled
                ? "Disable authenticator"
                : secret
                  ? "Enable authenticator"
                  : "Start setup"}
            </button>
          </form>
          <h3>Signed-in sessions</h3>
          {status.sessions.map((session) => (
            <div className="session-line" key={session.id}>
              <span>
                {session.current ? "This session" : "Other session"} · Expires{" "}
                {new Date(session.expires).toLocaleString()}
              </span>
              {!session.current && (
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => void submit("revoke", { sessionId: session.id })}
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
          {status.sessions.length > 1 && (
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void submit("revoke-others")}
            >
              Sign out everywhere else
            </button>
          )}
          <h3>Shared device</h3>
          <p>
            Signing out keeps offline drafts on this device. Clear this account’s cached characters
            to remove them, including unsynced edits. Server copies stay saved.
          </p>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Remove this account’s local drafts and cached characters, including unsynced edits, and sign out?",
                )
              ) {
                setBusy(true);
                void campaignRequest("/api/logout", { expectedViewer: account.id })
                  .then(() => {
                    clearCachedCharacters(account.id);
                    window.location.replace("/");
                  })
                  .catch(() => {
                    setBusy(false);
                    setMessage("Could not clear local data. Check your connection.");
                  });
              }
            }}
          >
            Clear local copies and sign out
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </dialog>
  );
}
