import { z } from "zod";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function campaignRequest(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await fetch(
    path,
    body === undefined
      ? { cache: "no-store", ...(signal ? { signal } : {}) }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          ...(signal ? { signal } : {}),
        },
  );
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error("Campaigns require the campaign server. Open the address provided by your GM.");
  const data: unknown = await response.json();
  if (!response.ok)
    throw new ApiError(response.status, z.object({ error: z.string() }).parse(data).error);
  if (
    [
      "/api/login",
      "/api/passkeys/login",
      "/api/logout",
      "/api/register",
      "/api/reset-password",
    ].includes(path)
  )
    window.dispatchEvent(new Event("character-session-change"));
  return data;
}

export class CampaignRequestUnconfirmed extends Error {
  constructor(cause: unknown) {
    super("The campaign server did not confirm the request. Check your connection and try again.", {
      cause,
    });
  }
}

export async function confirmCampaignRequest(
  path: string,
  body: Record<string, unknown> & { requestId: string },
): Promise<unknown> {
  const submit = () => campaignRequest(path, body, AbortSignal.timeout(5000));
  function check(cause: unknown) {
    if (cause instanceof ApiError && cause.status < 500) throw cause;
    if (!navigator.onLine) throw new CampaignRequestUnconfirmed(cause);
  }
  try {
    return await submit();
  } catch (cause) {
    check(cause);
  }
  try {
    return await submit();
  } catch (cause) {
    check(cause);
    throw new CampaignRequestUnconfirmed(cause);
  }
}
