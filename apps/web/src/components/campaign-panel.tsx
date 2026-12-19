"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { rosterPanels } from "../../../../packages/system-workflows/roster.mjs";
import { PartyCoverage, CampaignBoard } from "./campaign-panels";
import type { RulesPackages } from "../lib/server-data";
import { CharacterLibrary, type OpenSheetActions } from "./character-library";
import { ApiError, campaignRequest as request } from "../lib/campaign-api";
import { characterLibraryChanged } from "../lib/character-library";
import { ActionIcon } from "./action-icon";
import { CampaignDicePanel } from "./campaign-dice-panel";
import { LiveCampaignEncounter } from "./campaign-encounter";
import { LiveTeamEncounter } from "./team-encounter";
import {
  characterRules,
  gameSystemSchema,
  readStoredCharacter,
  type StoredCharacter,
} from "../lib/stored-character";

const membership = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(["gm", "player"]),
  systemId: gameSystemSchema,
  edition: z.string(),
  rulesAvailable: z.boolean(),
});
const homeSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), admin: z.number() }),
  campaigns: z.array(membership),
  systems: z.array(
    z.object({ systemId: gameSystemSchema, edition: z.string(), label: z.string() }),
  ),
});
const rosterSchema = z.object({
  panels: rosterPanels.optional(),
  viewerRole: z.enum(["gm", "player"]),
  rules: z.object({
    available: z.boolean(),
    packageVersion: z.string(),
    descendingInitiative: z.boolean(),
    teamEncounter: z.boolean(),
  }),
  members: z.array(z.object({ id: z.string(), name: z.string(), role: z.string() })),
  characters: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      ownerId: z.string(),
      owner: z.string(),
      revision: z.number().int().positive(),
    }),
  ),
});

export function CampaignPanel({
  character,
  rulesPackages,
  openSheet,
}: {
  character: StoredCharacter;
  rulesPackages: RulesPackages;
  openSheet: OpenSheetActions | undefined;
}) {
  const [home, setHome] = useState<z.infer<typeof homeSchema>>();
  const [campaign, setCampaign] = useState<z.infer<typeof membership>>();
  const [roster, setRoster] = useState<z.infer<typeof rosterSchema>>();
  const [libraryVersion, refreshLibrary] = useState(0);
  const [name, setName] = useState("");
  const [systemId, setSystemId] = useState("");
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const openCampaignId = openSheet?.campaignId;
  const currentRules = characterRules(character);

  const selectCampaign = useCallback(
    async (selected: z.infer<typeof membership>, signal?: AbortSignal) => {
      const data = rosterSchema.parse(
        await request("/api/campaigns/" + selected.id, undefined, signal),
      );
      if (signal?.aborted) return;
      setCampaign({ ...selected, role: data.viewerRole, rulesAvailable: data.rules.available });
      setRoster(data);
      setInvite("");
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function initialize() {
      try {
        const data = homeSchema.parse(await request("/api/campaigns", undefined, signal));
        if (signal.aborted) return;
        setHome(data);
        const selected = data.campaigns.find((entry) => entry.id === openCampaignId);
        if (selected) {
          await selectCampaign(selected, signal).catch((error: unknown) => {
            if (!signal.aborted)
              setMessage(
                error instanceof Error ? error.message : "Could not load the campaign roster.",
              );
          });
        }
      } catch (error) {
        if (!signal.aborted) {
          setMessage(error instanceof Error ? error.message : "Campaign server unavailable.");
        }
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }
    void initialize();
    return () => {
      controller.abort();
    };
  }, [openCampaignId, selectCampaign]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await operation();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setHome(undefined);
        setCampaign(undefined);
        setRoster(undefined);
        setInvite("");
      }
      setMessage(error instanceof Error ? error.message : "Campaign request failed.");
    } finally {
      setBusy(false);
    }
  }

  function refreshCharacters() {
    refreshLibrary((version) => version + 1);
    characterLibraryChanged();
  }

  async function enterCampaign(path: string, body: object) {
    const { id } = z.object({ id: z.string() }).parse(await request(path, body));
    const data = homeSchema.parse(await request("/api/campaigns"));
    setHome(data);
    setCode("");
    setName("");
    setSystemId("");
    const selected = data.campaigns.find((entry) => entry.id === id);
    if (selected) await selectCampaign(selected);
  }

  return (
    <section className="panel campaign-panel">
      <div className="panel-heading">
        <h2>Campaigns</h2>
      </div>
      <fieldset disabled={busy}>
        {home && (
          <>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(() => enterCampaign("/api/campaigns", { name, systemId }));
              }}
            >
              <label>
                Campaign name
                <input
                  value={name}
                  maxLength={80}
                  required
                  onChange={(event) => {
                    setName(event.target.value);
                  }}
                />
              </label>
              <label>
                Game system
                <select
                  required
                  value={systemId}
                  onChange={(event) => {
                    setSystemId(event.target.value);
                  }}
                >
                  <option value="" disabled>
                    Choose a game system
                  </option>
                  {home.systems.map((entry) => (
                    <option key={entry.systemId} value={entry.systemId}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </label>
              <button className="button primary">Create campaign</button>
            </form>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(() => enterCampaign("/api/join", { code: code.trim() }));
              }}
            >
              <label>
                Invitation code
                <input
                  value={code}
                  required
                  onChange={(event) => {
                    setCode(event.target.value);
                  }}
                />
              </label>
              <button className="button secondary">Join campaign</button>
            </form>
            <div>
              {home.campaigns.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="button secondary"
                  aria-pressed={campaign?.id === entry.id}
                  onClick={() => {
                    void run(() => selectCampaign(entry));
                  }}
                >
                  {entry.name}
                </button>
              ))}
            </div>
            {campaign && roster && (
              <>
                <div className="campaign-roster-heading">
                  <h3>{campaign.name}</h3>
                  {campaign.role === "gm" && (
                    <button
                      className="button danger icon-button"
                      type="button"
                      aria-label="Delete campaign"
                      title={`Delete ${campaign.name}`}
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Delete ${campaign.name}? Its characters return to their owners. Campaign history will be deleted.`,
                          )
                        )
                          return;
                        void run(async () => {
                          await request(`/api/campaigns/${campaign.id}/delete`, {
                            confirm: campaign.name,
                          });
                          setHome(homeSchema.parse(await request("/api/campaigns")));
                          setCampaign(undefined);
                          setRoster(undefined);
                          setInvite("");
                          refreshCharacters();
                          setMessage(`Deleted campaign ${campaign.name}.`);
                        });
                      }}
                    >
                      <ActionIcon name="delete" />
                    </button>
                  )}
                </div>

                <p>
                  {roster.members
                    .map((member) => member.name + " (" + member.role + ")")
                    .join(", ")}
                </p>
                <p>
                  {home.systems.find(
                    (entry) =>
                      entry.systemId === campaign.systemId && entry.edition === campaign.edition,
                  )?.label ?? `${campaign.systemId} ${campaign.edition}`}
                  {` · Rules package ${roster.rules.packageVersion}`}
                </p>
                {campaign.role === "gm" &&
                  roster.members.some((member) => member.id !== home.user.id) && (
                    <details>
                      <summary>Manage campaign members</summary>
                      <ul className="campaign-members">
                        {roster.members
                          .filter((member) => member.id !== home.user.id)
                          .map((member) => (
                            <li key={member.id}>
                              {member.name}
                              <button
                                type="button"
                                className="button secondary compact"
                                onClick={() => {
                                  if (
                                    !window.confirm(
                                      `Remove ${member.name} from this campaign? Their characters and rolls stay in the campaign.`,
                                    )
                                  )
                                    return;
                                  void run(async () => {
                                    await request(
                                      `/api/campaigns/${campaign.id}/members/${member.id}`,
                                      { action: "remove" },
                                    );
                                    await selectCampaign(campaign);
                                    setMessage(`${member.name} was removed.`);
                                  });
                                }}
                              >
                                Remove {member.name}
                              </button>
                              <button
                                type="button"
                                className="button secondary compact"
                                onClick={() => {
                                  if (
                                    !window.confirm(
                                      `Make ${member.name} the GM? You will become a player.`,
                                    )
                                  )
                                    return;
                                  void run(async () => {
                                    await request(
                                      `/api/campaigns/${campaign.id}/members/${member.id}`,
                                      { action: "transfer-gm" },
                                    );
                                    setHome(
                                      (current) =>
                                        current && {
                                          ...current,
                                          campaigns: current.campaigns.map((entry) =>
                                            entry.id === campaign.id
                                              ? { ...entry, role: "player" }
                                              : entry,
                                          ),
                                        },
                                    );
                                    await selectCampaign(campaign);
                                    setMessage(`${member.name} is now the GM.`);
                                  });
                                }}
                              >
                                Make {member.name} GM
                              </button>
                            </li>
                          ))}
                      </ul>
                    </details>
                  )}
                <div>
                  {campaign.role === "gm" && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        void run(async () => {
                          const data = z
                            .object({ code: z.string() })
                            .parse(await request("/api/campaigns/" + campaign.id + "/invite", {}));
                          setInvite(data.code);
                        });
                      }}
                    >
                      Create invitation
                    </button>
                  )}
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      void run(() => selectCampaign(campaign));
                    }}
                  >
                    Refresh roster
                  </button>
                </div>
                {invite && (
                  <label>
                    Single-use invitation (valid for 24 hours)
                    <input
                      readOnly
                      value={invite}
                      onFocus={(event) => {
                        event.target.select();
                      }}
                    />
                  </label>
                )}
                {roster.panels?.coverage && (
                  <PartyCoverage
                    key={campaign.id}
                    definition={roster.panels.coverage}
                    characters={roster.characters}
                  />
                )}
                <h4>Characters</h4>
                {!roster.rules.available && (
                  <p role="status">
                    The pinned rules build is unavailable. You can still download the saved sheets.
                  </p>
                )}
                {roster.characters.length === 0 ? (
                  <p>No characters in this campaign yet.</p>
                ) : (
                  <ul className="campaign-character-list">
                    {roster.characters.map((entry) => (
                      <li key={entry.id}>
                        <span className="character-row-name">
                          <strong>{entry.name}</strong>
                          <small>{entry.owner}</small>
                        </span>
                        <div className="character-row-actions">
                          {roster.rules.available &&
                            (campaign.role === "gm" || entry.ownerId === home.user.id) && (
                              <a
                                className="button secondary icon-button"
                                href={`/campaign-sheet?campaign=${encodeURIComponent(campaign.id)}&character=${encodeURIComponent(entry.id)}`}
                                target="_blank"
                                rel="noopener"
                                aria-label={`Edit campaign sheet for ${entry.name}`}
                                title={`Edit campaign sheet for ${entry.name}`}
                              >
                                <ActionIcon name="edit" />
                              </a>
                            )}
                          <button
                            type="button"
                            className="button secondary icon-button"
                            aria-label={`Download sheet for ${entry.name}`}
                            title={`Download sheet for ${entry.name}`}
                            onClick={() => {
                              void run(async () => {
                                const raw = await request(
                                  "/api/campaigns/" + campaign.id + "/characters/" + entry.id,
                                );
                                const copy = roster.rules.available
                                  ? readStoredCharacter(raw, rulesPackages)
                                  : raw;
                                const url = URL.createObjectURL(
                                  new Blob([JSON.stringify(copy, null, 2)], {
                                    type: "application/json",
                                  }),
                                );
                                const link = document.createElement("a");
                                link.href = url;
                                link.download = entry.name + ".json";
                                link.click();
                                URL.revokeObjectURL(url);
                              });
                            }}
                          >
                            <ActionIcon name="download" />
                          </button>
                          {(campaign.role === "gm" || entry.ownerId === home.user.id) && (
                            <button
                              className="button danger icon-button"
                              type="button"
                              aria-label={`Delete campaign character ${entry.name}`}
                              title={`Delete ${entry.name} from this campaign`}
                              onClick={() => {
                                if (!window.confirm(`Delete ${entry.name} from this campaign?`))
                                  return;
                                void run(async () => {
                                  await request(
                                    `/api/campaigns/${campaign.id}/characters/${entry.id}/delete`,
                                    { confirm: entry.name, expectedRevision: entry.revision },
                                  );
                                  await selectCampaign(campaign);
                                  refreshCharacters();
                                  setMessage(`Deleted ${entry.name}.`);
                                });
                              }}
                            >
                              <ActionIcon name="delete" />
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {!openSheet &&
                  currentRules.systemId === campaign.systemId &&
                  currentRules.edition === campaign.edition && (
                    <button
                      type="button"
                      className="button primary"
                      disabled={!roster.rules.available}
                      onClick={() => {
                        void run(async () => {
                          await request("/api/campaigns/" + campaign.id + "/characters", {
                            character,
                          });
                          await selectCampaign(campaign);
                          refreshCharacters();
                          setMessage("Campaign copy saved. Members can download this sheet.");
                        });
                      }}
                    >
                      Import a copy of {character.name}
                    </button>
                  )}
              </>
            )}
          </>
        )}
      </fieldset>
      {campaign && home && roster?.panels?.board && (
        <CampaignBoard
          key={[home.user.id, campaign.id, roster.viewerRole].join("/")}
          definition={roster.panels.board}
          userId={home.user.id}
          campaignId={campaign.id}
          role={roster.viewerRole}
        />
      )}
      {home && (
        <CharacterLibrary
          key={home.user.id + ":" + String(libraryVersion)}
          character={character}
          campaigns={home.campaigns}
          rulesPackages={rulesPackages}
          openSheet={openSheet}
          onCampaignChanged={async (id) => {
            if (campaign?.id === id) await run(() => selectCampaign(campaign));
          }}
        />
      )}
      {campaign && (
        <>
          {roster?.rules.descendingInitiative && (
            <LiveCampaignEncounter
              key={campaign.id}
              path={`/api/campaigns/${campaign.id}/encounter`}
            />
          )}
          {roster?.rules.teamEncounter && campaign.id !== openCampaignId && (
            <LiveTeamEncounter key={campaign.id} path={`/api/campaigns/${campaign.id}/encounter`} />
          )}
          {campaign.id !== openCampaignId && (
            <CampaignDicePanel
              key={campaign.id + "/rolls"}
              path={`/api/campaigns/${campaign.id}/rolls`}
            />
          )}
        </>
      )}
      <p role="status">{busy ? "Loading campaign…" : message}</p>
    </section>
  );
}
