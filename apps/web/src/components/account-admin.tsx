"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { campaignRequest } from "../lib/campaign-api";

const accountsSchema = z.object({
  users: z.array(z.object({ id: z.string(), name: z.string(), admin: z.number() })),
});

export function AccountAdmin({ userId }: { userId: string }) {
  const [accounts, setAccounts] = useState<z.infer<typeof accountsSchema>["users"]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [share, setShare] = useState<{ label: string; link: string }>();
  async function refresh() {
    setAccounts(accountsSchema.parse(await campaignRequest("/api/admin/accounts")).users);
  }
  useEffect(() => {
    void refresh().catch(() => {
      setMessage("Could not load accounts.");
    });
  }, []);
  function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    setShare(undefined);
    void action()
      .catch((cause: unknown) => {
        setMessage(cause instanceof Error ? cause.message : "Account action failed.");
      })
      .finally(() => {
        setBusy(false);
      });
  }
  return (
    <section className="panel account-admin">
      <h2>Account administration</h2>
      <button
        type="button"
        className="button secondary"
        disabled={busy}
        onClick={() => {
          run(async () => {
            const result = z
              .object({ link: z.string() })
              .parse(await campaignRequest("/api/admin/invite", {}));
            setShare({ label: "Registration link · expires in 24 hours", link: result.link });
          });
        }}
      >
        Invite a new user
      </button>
      <button
        type="button"
        className="button secondary"
        disabled={busy}
        onClick={() => {
          run(refresh);
        }}
      >
        Refresh accounts
      </button>
      <ul>
        {accounts.map(({ id, name, admin }) => (
          <li key={id}>
            <strong>
              {name}
              {admin ? " · Admin" : ""}
            </strong>
            <button
              type="button"
              className="button secondary compact"
              disabled={busy}
              onClick={() => {
                run(async () => {
                  const result = z
                    .object({ link: z.string() })
                    .parse(await campaignRequest(`/api/admin/accounts/${id}/reset`, {}));
                  setShare({
                    label: `Password reset link for ${name} · expires in 1 hour`,
                    link: result.link,
                  });
                });
              }}
            >
              Reset password for {name}
            </button>
            {id !== userId && (
              <button
                type="button"
                className="button secondary compact"
                disabled={busy}
                onClick={() => {
                  if (
                    !window.confirm(
                      `Delete the account for ${name}? Their private characters will be deleted.`,
                    )
                  )
                    return;
                  run(async () => {
                    await campaignRequest(`/api/admin/accounts/${id}/delete`, { confirm: name });
                    await refresh();
                    setMessage(`Deleted account ${name}.`);
                  });
                }}
              >
                Delete account {name}
              </button>
            )}
          </li>
        ))}
      </ul>
      {share && (
        <label>
          {share.label}
          <input
            readOnly
            value={share.link}
            onFocus={(event) => {
              event.currentTarget.select();
            }}
          />
        </label>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
