import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { ApiError, campaignRequest } from "./campaign-api";

export function supportsPasskeys() {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    !/^[\d.]+$|^\[/.test(window.location.hostname) &&
    browserSupportsWebAuthn()
  );
}

export function passkeyMessage(error: unknown) {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.name === "InvalidStateError")
    return "This device already has a passkey for this account.";
  if (error instanceof Error && ["NotAllowedError", "AbortError"].includes(error.name))
    return "Passkey request canceled or timed out. Try again when ready.";
  return "Could not use a passkey. Check your connection and device, or use another sign-in method.";
}

export async function loginWithPasskey(otp: FormDataEntryValue | null, signal: AbortSignal) {
  const optionsJSON = (await campaignRequest(
    "/api/passkeys/options",
    {},
    signal,
  )) as PublicKeyCredentialRequestOptionsJSON;
  signal.throwIfAborted();
  const passkey = await startAuthentication({ optionsJSON });
  signal.throwIfAborted();
  await campaignRequest("/api/passkeys/login", { passkey, otp }, signal);
}

export async function registerPasskey(
  expectedViewer: string,
  fields: FormData,
  signal: AbortSignal,
) {
  const optionsJSON = (await campaignRequest(
    "/api/security/passkeys/options",
    { ...Object.fromEntries(fields), expectedViewer },
    signal,
  )) as PublicKeyCredentialCreationOptionsJSON;
  signal.throwIfAborted();
  const passkey = await startRegistration({ optionsJSON });
  signal.throwIfAborted();
  await campaignRequest("/api/security/passkeys/register", { passkey, expectedViewer }, signal);
}
