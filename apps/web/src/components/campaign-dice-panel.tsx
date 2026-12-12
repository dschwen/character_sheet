"use client";

import { useCallback, useEffect, useState } from "react";
import { campaignRequest } from "../lib/campaign-api";
import { diceColorSchema, publishCampaignRoll, rollFeedSchema } from "../lib/campaign-dice";
import { useCampaignUpdates } from "../lib/campaign-updates";
import {
  parseDiceExpressions,
  resolveDiceExpression,
  rollDiceExpression,
  type DiceExpressionResult,
} from "../lib/dice-expression";
import { defaultDiceColor, diceLabelColor, rollDiceGroupsFullscreen } from "../lib/fullscreen-dice";
import { CampaignQuickRoll } from "./campaign-quick-roll";

const dicePreferencesChannel = "dnd-campaign-dice-preferences";

export function CampaignDicePanel({
  path,
  characterId,
  onColorChanged,
  syncColor = path !== undefined,
}: {
  path: string | undefined;
  syncColor?: boolean;
  characterId?: string;
  onColorChanged?: (color: string) => void;
}) {
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!path) return { revision: 0, rolls: [] };
      return rollFeedSchema.parse(await campaignRequest(path, undefined, signal));
    },
    [path],
  );
  const { latest, connection } = useCampaignUpdates(path, -1, load);
  const [color, setColor] = useState(defaultDiceColor);
  const [choice, setChoice] = useState(defaultDiceColor);
  const [expression, setExpression] = useState("d20");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const roll = latest?.rolls[0];
  const reachable = connection !== "offline" && connection !== "unavailable";

  useEffect(() => {
    if (!syncColor) return;
    const controller = new AbortController();
    const channel =
      typeof BroadcastChannel === "undefined"
        ? undefined
        : new BroadcastChannel(dicePreferencesChannel);
    function loadColor() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]);
      void campaignRequest("/api/dice-preferences", undefined, signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          const saved = diceColorSchema.parse(result).color;
          setColor(saved);
          setChoice(saved);
          onColorChanged?.(saved);
        })
        .catch(() => {
          if (!controller.signal.aborted) setMessage("Could not load your dice color.");
        });
    }
    loadColor();
    channel?.addEventListener("message", loadColor);
    return () => {
      controller.abort();
      channel?.close();
    };
  }, [onColorChanged, syncColor]);

  async function useDice(input: string) {
    if (busy) return;
    setMessage("");
    try {
      const requests = parseDiceExpressions(input);
      setBusy(true);
      const results: DiceExpressionResult[] = [];
      for (const request of requests) {
        results.push(
          await rollDiceGroupsFullscreen(request.groups, color)
            .then((dice) => resolveDiceExpression(request, dice))
            .catch(() => rollDiceExpression(request)),
        );
      }
      const summary = (rolls: typeof results) =>
        rolls.map(({ label, total }) => `${label} = ${String(total)}`).join(" · ");
      if (!path || !navigator.onLine) {
        setMessage(`${summary(results)}${path ? " · Rolled locally while offline." : ""}`);
        return;
      }
      setMessage(`${summary(results)} · Sharing with campaign…`);
      const unconfirmed: DiceExpressionResult[] = [];
      for (const result of results) {
        try {
          await publishCampaignRoll(path, result, characterId);
        } catch {
          unconfirmed.push(result);
        }
      }
      setMessage(
        unconfirmed.length
          ? `The campaign did not confirm these rolls. ${summary(unconfirmed)}.`
          : "",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not roll the dice.");
    } finally {
      setBusy(false);
    }
  }

  async function saveColor() {
    setBusy(true);
    setMessage("");
    try {
      const saved = diceColorSchema.parse(
        await campaignRequest(
          "/api/dice-preferences",
          { color: choice },
          AbortSignal.timeout(5000),
        ),
      ).color;
      setColor(saved);
      onColorChanged?.(saved);
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel(dicePreferencesChannel);
        channel.postMessage("changed");
        channel.close();
      }
      setMessage("Dice color saved.");
    } catch {
      setMessage("Could not save your dice color.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="panel campaign-dice" open={characterId === undefined ? true : undefined}>
      <summary>
        <strong>{path ? "Campaign dice" : "Dice"}</strong>
        {roll && (
          <span
            className="campaign-die"
            style={{ backgroundColor: roll.color, color: diceLabelColor(roll.color) }}
          >
            {roll.total}
          </span>
        )}
        {roll && (
          <span>
            {roll.actor}
            {roll.character ? ` · ${roll.character}` : ""} · {roll.label}
          </span>
        )}
      </summary>
      <div className="campaign-dice-actions">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void useDice(expression);
          }}
        >
          <label className="campaign-dice-expression">
            Roll expression
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="2d20+2d8, 3d8+2"
              required
              value={expression}
              onChange={(event) => {
                setExpression(event.target.value);
              }}
            />
          </label>
          <div className="campaign-roll-buttons">
            <button type="submit" className="button primary" disabled={busy}>
              Roll dice
            </button>
            <CampaignQuickRoll
              disabled={busy}
              onRoll={(die) => {
                void useDice(die);
              }}
            />
          </div>
        </form>
        {syncColor && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saveColor();
            }}
          >
            <label>
              My dice color
              <input
                type="color"
                value={choice}
                onChange={(event) => {
                  setChoice(event.target.value);
                }}
              />
            </label>
            <button
              className="button secondary"
              type="submit"
              disabled={busy || choice === color || !reachable}
            >
              Save color
            </button>
          </form>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {path && !reachable && (
        <p role="status">Dice sharing is unavailable. You can still roll locally.</p>
      )}
      {latest?.rolls.length === 0 && <p>No campaign rolls yet.</p>}
      {path && (
        <ol
          className="campaign-rolls"
          role="list"
          aria-label="Recent campaign rolls"
          aria-live="polite"
        >
          {latest?.rolls.map((entry) => (
            <li key={entry.sequence} data-roll={entry.sequence}>
              <strong
                className="campaign-die"
                aria-label={`Total ${String(entry.total)}`}
                style={{ backgroundColor: entry.color, color: diceLabelColor(entry.color) }}
              >
                {entry.total}
              </strong>
              <div>
                <strong>
                  {entry.actor}
                  {entry.character ? ` · ${entry.character}` : ""}
                </strong>{" "}
                · {entry.label}
                <br />
                <span>{entry.expression}</span>
                {entry.detail && <small>{entry.detail}</small>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
