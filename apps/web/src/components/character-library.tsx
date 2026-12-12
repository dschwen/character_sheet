"use client";

import { useEffect, useState } from "react";
import type { LoadedRulesPackage } from "@dnd/rules-api";
import { campaignRequest } from "../lib/campaign-api";
import { characterLibraryChanged, characterUrl, librarySchema } from "../lib/character-library";
import type { z } from "zod";
import { NewCharacter } from "./new-character";
import type { GameSystemId, StoredCharacter } from "../lib/stored-character";
import { characterCaption } from "../lib/system-presentation";
import { ActionIcon } from "./action-icon";

export interface OpenSheetActions {
  campaignId: string | null;
  canMove: boolean;
  move: (campaignId: string | null) => Promise<void>;
}

export function CharacterLibrary({
  character,
  campaigns,
  rulesPackage,
  onCampaignChanged,
  openSheet,
}: {
  character: StoredCharacter;
  campaigns: {
    id: string;
    name: string;
    systemId: GameSystemId;
    edition: string;
    rulesAvailable: boolean;
  }[];
  rulesPackage: LoadedRulesPackage;
  onCampaignChanged: (id: string) => Promise<void>;
  openSheet: OpenSheetActions | undefined;
}) {
  const [library, setLibrary] = useState<z.infer<typeof librarySchema>["characters"]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [building, setBuilding] = useState(false);
  async function refresh() {
    setLibrary(librarySchema.parse(await campaignRequest("/api/characters")).characters);
  }
  useEffect(() => {
    void refresh().catch(() => {
      setMessage("Could not load characters.");
    });
  }, []);
  function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    void action()
      .catch((cause: unknown) => {
        setMessage(cause instanceof Error ? cause.message : "Character action failed.");
      })
      .finally(() => {
        setBusy(false);
        characterLibraryChanged();
      });
  }
  async function save(document: StoredCharacter) {
    await campaignRequest("/api/characters", { character: document });
    setBuilding(false);
    await refresh();
    setMessage(`${document.name} saved to My characters.`);
  }
  return (
    <section className="panel character-library">
      <h3>My characters</h3>
      <div>
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => {
            setBuilding(true);
          }}
        >
          Create character
        </button>
        {!openSheet && (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => {
              run(() => save(character));
            }}
          >
            Save open character
          </button>
        )}
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => {
            run(refresh);
          }}
        >
          Refresh characters
        </button>
      </div>
      <ul>
        {(openSheet
          ? library.toSorted(
              (a, b) => Number(b.id === character.id) - Number(a.id === character.id),
            )
          : library
        ).map(({ id, name, revision, campaignId, campaignName, system, edition }) => {
          const compatible = campaigns.filter(
            (campaign) =>
              campaign.systemId === system &&
              campaign.edition === edition &&
              campaign.rulesAvailable,
          );
          const active =
            id === character.id && campaignId === openSheet?.campaignId ? openSheet : undefined;
          const moveDisabled = busy || active?.canMove === false;
          const caption = characterCaption(system, campaignName, true);
          const url = characterUrl({ id, campaignId });
          const path = (campaignId ? `/api/campaigns/${campaignId}` : "/api") + "/characters/" + id;
          return (
            <li key={id}>
              <span className="character-row-name">
                <strong>{name}</strong>
                {caption && <small>{caption}</small>}
              </span>
              <div className="character-row-actions">
                <a
                  className="button secondary icon-button"
                  href={url}
                  target="_blank"
                  rel="noopener"
                  aria-label={`Open ${name}`}
                  title={`Open ${name}`}
                >
                  <ActionIcon name="open" />
                </a>
                <button
                  type="button"
                  className="button secondary icon-button"
                  aria-label={`Rename ${name}`}
                  title={`Rename ${name}`}
                  disabled={busy}
                  onClick={() => {
                    const nextName = window.prompt("Character name", name)?.trim();
                    if (!nextName || nextName === name) return;
                    run(async () => {
                      await campaignRequest(path + "/rename", {
                        expectedRevision: revision,
                        name: nextName,
                      });
                      await refresh();
                      if (campaignId) await onCampaignChanged(campaignId);
                    });
                  }}
                >
                  <ActionIcon name="edit" />
                </button>
                <button
                  type="button"
                  className="button danger icon-button"
                  aria-label={`Delete ${name}`}
                  title={`Delete ${name}`}
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(`Delete ${name}?`)) return;
                    run(async () => {
                      await campaignRequest(path + "/delete", {
                        expectedRevision: revision,
                        confirm: name,
                      });
                      await refresh();
                      if (campaignId) await onCampaignChanged(campaignId);
                      setMessage(`Deleted ${name}.`);
                    });
                  }}
                >
                  <ActionIcon name="delete" />
                </button>
                {campaignId && (
                  <button
                    className="button secondary icon-button"
                    type="button"
                    aria-label={`Unassign ${name}`}
                    title={`Move ${name} to My characters`}
                    disabled={moveDisabled}
                    onClick={() => {
                      if (!window.confirm(`Move ${name} out of ${campaignName ?? "the campaign"}?`))
                        return;
                      run(async () => {
                        if (active) {
                          await active.move(null);
                          return;
                        }
                        await campaignRequest(path + "/unassign", { expectedRevision: revision });
                        await refresh();
                        await onCampaignChanged(campaignId);
                        setMessage(`${name} moved to My characters.`);
                      });
                    }}
                  >
                    <ActionIcon name="unassign" />
                  </button>
                )}
              </div>
              {!campaignId && compatible.length > 0 && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const target = new FormData(event.currentTarget).get("campaign");
                    if (typeof target !== "string") return;
                    run(async () => {
                      if (active) {
                        await active.move(target);
                        return;
                      }
                      await campaignRequest(path + "/assign", {
                        campaignId: target,
                        expectedRevision: revision,
                      });
                      await refresh();
                      await onCampaignChanged(target);
                      setMessage(`Assigned ${name} to the campaign.`);
                    });
                  }}
                >
                  <label>
                    Campaign for {name}
                    <select name="campaign" required disabled={moveDisabled} defaultValue="">
                      <option value="" disabled>
                        Choose a campaign
                      </option>
                      {compatible.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="button secondary compact"
                    aria-label={`Assign ${name}`}
                    disabled={moveDisabled}
                  >
                    Assign
                  </button>
                </form>
              )}
              {active?.canMove === false && (campaignId !== null || compatible.length > 0) && (
                <small>Wait for the open character to finish syncing before moving it.</small>
              )}
            </li>
          );
        })}
      </ul>
      {message && <p role="status">{message}</p>}
      {building && (
        <NewCharacter
          rulesPackage={rulesPackage}
          onCancel={() => {
            setBuilding(false);
          }}
          onComplete={(document) => {
            if (!busy) run(() => save(document));
          }}
        />
      )}
    </section>
  );
}
