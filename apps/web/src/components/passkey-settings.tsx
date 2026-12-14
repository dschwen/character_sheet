import { useEffect, useRef, useState } from "react";
import { WebAuthnAbortService } from "@simplewebauthn/browser";
import { campaignRequest } from "../lib/campaign-api";
import { supportsPasskeys, passkeyMessage, registerPasskey } from "../lib/passkeys";

interface SavedPasskey {
  id: string;
  label: string;
  created: number;
}

export function PasskeySettings({
  accountId,
  legacy,
  enabled,
  passkeys,
  refresh,
}: {
  accountId: string;
  legacy: boolean;
  enabled: boolean;
  passkeys: SavedPasskey[];
  refresh: () => Promise<void>;
}) {
  const [edit, setEdit] = useState<SavedPasskey | "add">();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      WebAuthnAbortService.cancelCeremony();
    },
    [],
  );
  async function submit(fields: FormData) {
    if (!edit) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage("");
    try {
      if (edit === "add") await registerPasskey(accountId, fields, controller.signal);
      else
        await campaignRequest(
          "/api/security/passkeys/remove",
          { ...Object.fromEntries(fields), expectedViewer: accountId, id: edit.id },
          controller.signal,
        );
      setEdit(undefined);
      await refresh();
      setMessage(
        edit === "add" ? "Passkey added." : "Passkey removed. Other sessions were signed out.",
      );
    } catch (error) {
      setMessage(passkeyMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Passkeys">
      <h3>Passkeys</h3>
      <p>
        Use your device PIN, fingerprint, face or security key to sign in.{" "}
        {enabled && "You’ll still need your authenticator code."}
      </p>
      {passkeys.map((item) => (
        <div className="session-line" key={item.id}>
          <span>
            <strong>{item.label}</strong>
            <br />
            Added {new Date(item.created).toLocaleDateString()}
          </span>
          <button
            type="button"
            className="button secondary"
            disabled={!!edit}
            aria-label={"Remove passkey " + item.label}
            onClick={() => {
              setMessage("");
              setEdit(item);
            }}
          >
            Remove
          </button>
        </div>
      ))}
      {edit ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget));
          }}
        >
          {edit === "add" ? (
            <label>
              Passkey name
              <input
                name="label"
                required
                maxLength={60}
                placeholder="My phone"
                autoComplete="off"
              />
            </label>
          ) : (
            <p>
              Remove <strong>{edit.label}</strong> and sign out all other sessions? You can also
              delete the saved passkey in your device settings.
            </p>
          )}
          <label>
            {legacy ? "Confirm access key" : "Confirm password"}
            <input
              type="password"
              name={legacy ? "key" : "password"}
              required
              autoComplete="current-password"
            />
          </label>
          {enabled && (
            <label>
              Passkey authenticator code
              <input
                name="otp"
                required
                inputMode="numeric"
                pattern="[0-9]{6}"
                autoComplete="one-time-code"
              />
            </label>
          )}
          <button type="submit" className="button primary" disabled={busy}>
            {edit === "add" ? "Create passkey" : "Confirm removal"}
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => {
              setEdit(undefined);
              setMessage("");
            }}
          >
            Cancel
          </button>
        </form>
      ) : supportsPasskeys() ? (
        <button
          className="button secondary"
          type="button"
          disabled={busy || passkeys.length >= 10}
          onClick={() => {
            setMessage("");
            setEdit("add");
          }}
        >
          Add passkey
        </button>
      ) : (
        <p>Open this site in a passkey-compatible browser over HTTPS to add one.</p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
