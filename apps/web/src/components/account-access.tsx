"use client";

import { useEffect, useId, useRef, useState } from "react";
import { WebAuthnAbortService } from "@simplewebauthn/browser";
import { supportsPasskeys, loginWithPasskey, passkeyMessage } from "../lib/passkeys";
import { campaignRequest } from "../lib/campaign-api";

export type AccountAccessMode = "login" | "register" | "reset";

export function AccountAccess({
  onSuccess,
  onClose,
  initialMode,
  code,
  available,
}: {
  onSuccess: () => void;
  onClose: () => void;
  initialMode: AccountAccessMode;
  code?: string | undefined;
  available: boolean;
}) {
  const [mode, setMode] = useState(initialMode);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const current = dialog.current;
    current?.showModal();
    return () => {
      active.current?.abort();
      WebAuthnAbortService.cancelCeremony();
      current?.close();
    };
  }, []);
  const reset = mode === "reset";
  const register = mode === "register";
  const title = reset ? "Reset password" : register ? "Create account" : "Sign in";
  return (
    <dialog
      ref={dialog}
      className="form-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id={heading}>{title}</h2>
        <button
          className="button secondary"
          type="button"
          aria-label="Close account dialog"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      {available ? (
        <>
          {mode === "login" && (
            <p>Characters saved in this browser sync to your account when you sign in.</p>
          )}
          <form
            key={mode}
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              setBusy(true);
              setMessage("");
              void (async () => {
                try {
                  await campaignRequest(
                    reset ? "/api/reset-password" : register ? "/api/register" : "/api/login",
                    Object.fromEntries(fields),
                  );
                  onSuccess();
                } catch (cause) {
                  setMessage(cause instanceof Error ? cause.message : "Could not sign in.");
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            {mode === "login" && supportsPasskeys() && (
              <>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={(event) => {
                    const form = event.currentTarget.form;
                    if (!form) return;
                    const controller = new AbortController();
                    active.current = controller;
                    setBusy(true);
                    setMessage("");
                    void loginWithPasskey(new FormData(form).get("otp"), controller.signal)
                      .then(onSuccess)
                      .catch((error: unknown) => {
                        setMessage(passkeyMessage(error));
                      })
                      .finally(() => {
                        setBusy(false);
                      });
                  }}
                >
                  Sign in with a passkey
                </button>
                <small>
                  If you use an authenticator app, enter its code below before choosing a passkey.
                </small>
              </>
            )}
            {reset && (
              <p>
                Resetting your password will remove existing passkeys and sign out your other
                sessions.
              </p>
            )}
            {!reset && (
              <label>
                Username
                <input name="username" autoComplete="username" required maxLength={80} />
              </label>
            )}
            <label>
              {reset || register ? "New password" : "Password"}
              <input
                name="password"
                type="password"
                autoComplete={reset || register ? "new-password" : "current-password"}
                required
                minLength={reset || register ? 12 : undefined}
                maxLength={128}
              />
            </label>
            {!register && (
              <label>
                Authenticator code (if enabled)
                <input
                  name="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                />
              </label>
            )}
            {register && (
              <label>
                Account invitation code
                <input name="code" autoComplete="off" required defaultValue={code ?? ""} />
              </label>
            )}
            {reset && <input type="hidden" name="code" value={code ?? ""} />}
            <button className="button primary" disabled={busy}>
              {title}
            </button>
            {!reset && (
              <button
                className="button secondary"
                type="button"
                disabled={busy}
                onClick={() => {
                  setMode(register ? "login" : "register");
                  setMessage("");
                }}
              >
                {register ? "Back to sign in" : "Register with an invitation"}
              </button>
            )}
          </form>
          {mode === "login" && (
            <details>
              <summary>Sign in with a legacy access key</summary>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  const key = data.get("key");
                  if (typeof key !== "string") return;
                  setBusy(true);
                  setMessage("");
                  void campaignRequest("/api/login", { key: key.trim(), otp: data.get("otp") })
                    .then(onSuccess)
                    .catch((cause: unknown) => {
                      setMessage(cause instanceof Error ? cause.message : "Could not sign in.");
                    })
                    .finally(() => {
                      setBusy(false);
                    });
                }}
              >
                <label>
                  Account access key
                  <input name="key" type="password" required />
                </label>
                <label>
                  Key account authenticator code (if enabled)
                  <input
                    name="otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                  />
                </label>
                <button className="button primary" disabled={busy}>
                  Sign in with key
                </button>
              </form>
            </details>
          )}
          {message && <p role="status">{message}</p>}
        </>
      ) : (
        <p>
          Account access requires a connection to the campaign server. You can keep working in this
          browser.
        </p>
      )}
    </dialog>
  );
}
