# Campaign deployment

Production runs from the repository root with Docker Compose. The campaign process serves the static export and API. A second container takes daily SQLite snapshots. Use one campaign process per database. The previous systemd service and its SQLite directory are offline.

## Network and startup

The current deployment publishes HTTP at `192.168.1.25:9991`. The HTTPS reverse proxy on `192.168.1.49` serves `https://rpg.schwen.de`. Keep the proxy password enabled during rollout.

On a new installation, copy [the example](../deploy/docker.env.example) to `.env` and adjust these values. The repository ignores the local file.

| Variable        | Meaning                                                         |
| --------------- | --------------------------------------------------------------- |
| CAMPAIGN_BIND   | Private address of the Docker host. Defaults to loopback.       |
| CAMPAIGN_PORT   | Published HTTP port, default 9991. Internal port stays 9991.    |
| CAMPAIGN_PROXY  | IP of the immediate reverse proxy as observed by the container. |
| CAMPAIGN_ORIGIN | Browser-visible HTTPS origin without a path.                    |

The application accepts HTTP only from that peer and internal loopback. All other peers receive 403. This is an application check. Docker publishes a TCP listener. Restrict the port to the proxy in the network firewall as well, and never forward it from the internet. The LAN hop carries plaintext HTTP, so keep it on a trusted segment or use a protected tunnel.

Preserve the browser's `Origin` header. Have the proxy overwrite `X-Forwarded-For` with the connecting client address or append the verified client address. Only the last address from the configured proxy is used. Without it, clients share the proxy's IP limits. Forward cookies and security headers. Disable response buffering for SSE and allow the 15-second heartbeat. Keep TLS and HSTS enabled on the proxy, including on its own error responses.

```sh
docker compose config --quiet
docker compose build
docker compose up -d --wait --no-build
docker compose ps
docker compose logs --tail 50
```

The image pins Node 24.24.0 by digest and pnpm 10.34.10. The build uses the frozen lockfile. The runtime contains the compiled rules, content, static site, server scripts, Zod and the SimpleWebAuthn server library. The service has a read-only root, UID 10001, no Linux capabilities, 1 GiB memory and two CPUs. Both services restart unless explicitly stopped.

## Administration

Use the CLI **in the running campaign container** so commands target the active database. On a fresh install the first command prints a private access key once. Store it securely. Promote the account, sign in and use the Admin menu for the other players.

```sh
docker compose exec campaign node apps/web/scripts/campaign-cli.mjs create-user Morgan
docker compose exec campaign node apps/web/scripts/campaign-cli.mjs make-admin Morgan
```

The same CLI accepts `rotate-key`, `revoke-sessions`, `disable-mfa` and `upgrade-rules`. Verify the account owner's identity before using `disable-mfa USERNAME` for recovery. It invalidates the user's sessions and reset links. Sign-in upgrades older password hashes automatically.

In **Account security**, enter your current password or legacy key, then enter the displayed setup key in an authenticator app and confirm with a six-digit code. Setup expires after ten minutes. Enabling or disabling the authenticator signs out other sessions. A fresh code is also required during password reset. The panel lists sessions and lets you revoke them. On shared devices use **Clear local copies and sign out** after syncing. It deletes unsynced drafts for the active account. Anonymous characters and other accounts' data stay in that browser.

## Passkey sign-in

Sign in once with your password or legacy access key. In **Account security → Add passkey**, choose a name such as “Laptop”, confirm your current credentials and select **Create passkey**. Approve the browser prompt on your device. Accounts can register up to ten passkeys.

Next time, choose **Sign in with a passkey** and select an account on your device. No username or password is needed. If you use an authenticator app, enter a fresh six-digit code before selecting the passkey button. You also need a fresh code when adding or removing a passkey.

Use the public HTTPS hostname. The server checks the configured origin and uses its hostname as the WebAuthn relying party ID. Changing the hostname requires enrolling new passkeys. For local development use `http://localhost:9991` as both the browser URL and `CAMPAIGN_ORIGIN`. A pending sign-in or setup expires after two minutes or a server restart. The outer reverse proxy password remains separate.

If you lose a device, sign in with a different method and remove the passkey from **Account security**. Removing one signs out all other sessions. Redeeming a password reset link, rotating a legacy key or deleting the account revokes all its registered passkeys. You may also need to delete stale entries in your device’s password manager.

## Backups and recovery

The live file is `/data/campaign.sqlite` in the Compose data volume. The backup container has read-only access to that volume, no network, and exclusive access to the backup volume. It checks hourly and takes one verified SQLite snapshot per UTC day, keeping seven. The first successful run of the day determines that day's recovery point. Snapshots contain sensitive account information, including authenticator secrets. Store encrypted copies off the host for disaster recovery.

To export the most recent completed snapshot to a private directory, choose an unused destination name outside the checkout.

```sh
umask 077
docker compose exec -T backup ls -l /backups
docker compose exec -T backup cat /backups/daily-YYYY-MM-DD.sqlite > "$HOME/campaign-recovery.sqlite"
```

To verify a restore, use a fresh project name. The restore command checks database integrity, foreign keys, rule pins and saved documents. It refuses to overwrite an existing database. A restore test does not need a published port.

```sh
docker compose -p character-sheet-recovery run --rm --no-deps -T campaign node apps/web/scripts/campaign-restore.mjs < "$HOME/campaign-recovery.sqlite"
```

For actual recovery stop the original services, start the verified recovery project with `docker compose -p character-sheet-recovery up -d --no-build --wait`, and use its project name for subsequent commands. Keep the original volumes until recovery has been checked. Never use `down --volumes` on a project whose data you need.

The December 14 migration preserved the previous database, a cutover snapshot and the previous runtime under `~/.local/state/character-sheet/`. These copies stop at migration time. Switching back without reconciling later writes loses changes. Never point old code at upgraded credentials or accounts with MFA.

## Limits and verification

- Auth requests allow 30 per IP and 120 globally per minute. Sign-in uses progressive delays and a maximum of ten attempts per normalized username in five minutes. Single-use tokens have separate budgets. Limits live in one server process and reset on restart.
- Requests allow 1,200 per IP and 6,000 overall per minute. Each account has 600 requests and 150 writes per minute, 12 sessions and 24 concurrent streams. The server allows 256 streams and 512 connections.
- Auth JSON is capped at 4 KiB. Other JSON is capped at 512 KiB with additional nesting, text and collection limits. Each account can store 200 characters and manage 50 campaigns. A campaign can contain 100 active members and 200 characters.
- Each campaign retains the latest 10,000 rolls and 10,000 command receipts. Retry deduplication applies within those histories. The SQLite page limit is 262,144 pages, normally 1 GiB. Monitor disk usage separately for snapshots, WAL and manual upgrade backups.
- Structured logs record authentication, administrative activity, membership changes and denials. They include IP addresses and account identifiers. Keep access restricted.

For dependency updates change the pinned image, package versions and lockfile together. Run `pnpm audit`, `pnpm build`, `pnpm check`, `node --test apps/web/scripts/campaign-security.test.mjs` and the browser tests using the pinned toolchain. Build a new image and run the Compose startup commands above. Verify both containers are healthy, confirm an untrusted source gets 403 and test login, live updates and sign-out through the authenticated proxy. Keep the previous image available until verification completes.
