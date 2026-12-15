"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { campaignRequest } from "../lib/campaign-api";
import { diceStyleSchema, publishCampaignRoll, rollFeedSchema } from "../lib/campaign-dice";
import { useCampaignUpdates } from "../lib/campaign-updates";
import {
  parseDiceExpressions,
  resolveDiceExpression,
  rollDiceExpression,
  type DiceExpressionResult,
} from "../lib/dice-expression";
import {
  defaultDiceStyle,
  diceLabelColor,
  replayDiceFullscreen,
  rollDiceGroupsFullscreen,
  type DiceStyle,
} from "../lib/fullscreen-dice";
import { CampaignQuickRoll } from "./campaign-quick-roll";

const maximumFaceLength = 24;
const dieFaces = [
  { key: "lowFace", value: "1" },
  { key: "highFace", value: "20" },
] as const;
const dicePreferencesChannel = "dnd-campaign-dice-preferences";

export function CampaignDicePanel({
  path,
  characterId,
  onStyleChanged,
  syncStyle = path !== undefined,
}: {
  path: string | undefined;
  syncStyle?: boolean;
  characterId?: string;
  onStyleChanged?: (style: DiceStyle) => void;
}) {
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!path) return { revision: 0, rolls: [] };
      return rollFeedSchema.parse(await campaignRequest(path, undefined, signal));
    },
    [path],
  );
  const { latest, connection } = useCampaignUpdates(path, -1, load);
  const [style, setStyle] = useState(defaultDiceStyle);
  const [choice, setChoice] = useState(defaultDiceStyle);
  const [expression, setExpression] = useState("d20");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [gmPublicChoice, setGmPublicChoice] = useState<boolean>();
  const gmRollsPublic = gmPublicChoice ?? latest?.gmRollsPublic;
  const replayed = useRef<number | undefined>(undefined);
  const roll = latest?.rolls[0];

  // Other members' rolls arrive as data; throw them on this screen in their owner's dice.
  useEffect(() => {
    if (!latest) return;
    const previous = replayed.current;
    replayed.current = Math.max(previous ?? 0, latest.revision);
    if (previous === undefined || document.hidden) return;
    for (const entry of latest.rolls.toReversed()) {
      if (entry.sequence <= previous || entry.mine || !entry.dice?.length) continue;
      const { color, lowFace, highFace } = entry;
      void replayDiceFullscreen(entry.dice, { color, lowFace, highFace }).catch(() => {
        // Without WebGL the roll still appears in the list.
      });
    }
  }, [latest]);

  async function chooseGmVisibility(visible: boolean) {
    if (!path) return;
    const before = gmRollsPublic;
    setGmPublicChoice(visible);
    setBusy(true);
    setMessage("");
    try {
      await campaignRequest(`${path}/visibility`, { public: visible }, AbortSignal.timeout(5000));
    } catch {
      setGmPublicChoice(before);
      setMessage("Could not change who sees your rolls.");
    } finally {
      setBusy(false);
    }
  }
  const changed =
    choice.color !== style.color || dieFaces.some(({ key }) => choice[key] !== style[key]);
  const reachable = connection !== "offline" && connection !== "unavailable";

  useEffect(() => {
    if (!syncStyle) return;
    const controller = new AbortController();
    const channel =
      typeof BroadcastChannel === "undefined"
        ? undefined
        : new BroadcastChannel(dicePreferencesChannel);
    function loadStyle() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]);
      void campaignRequest("/api/dice-preferences", undefined, signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          const saved = diceStyleSchema.parse(result);
          setStyle(saved);
          setChoice(saved);
          onStyleChanged?.(saved);
        })
        .catch(() => {
          if (!controller.signal.aborted) setMessage("Could not load your dice settings.");
        });
    }
    loadStyle();
    channel?.addEventListener("message", loadStyle);
    return () => {
      controller.abort();
      channel?.close();
    };
  }, [onStyleChanged, syncStyle]);

  async function useDice(input: string) {
    if (busy) return;
    setMessage("");
    try {
      const requests = parseDiceExpressions(input);
      setBusy(true);
      const results: DiceExpressionResult[] = [];
      for (const request of requests) {
        results.push(
          await rollDiceGroupsFullscreen(request.groups, style)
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

  async function saveStyle() {
    setBusy(true);
    setMessage("");
    try {
      const saved = diceStyleSchema.parse(
        await campaignRequest("/api/dice-preferences", { ...choice }, AbortSignal.timeout(5000)),
      );
      setStyle(saved);
      setChoice(saved);
      onStyleChanged?.(saved);
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel(dicePreferencesChannel);
        channel.postMessage("changed");
        channel.close();
      }
      setMessage("Dice settings saved.");
    } catch {
      setMessage("Could not save your dice settings.");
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
            {roll.secret ? " · Secret" : ""}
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
        {gmRollsPublic !== undefined && (
          <label className="campaign-roll-visibility">
            <input
              type="checkbox"
              checked={gmRollsPublic}
              disabled={busy || !reachable}
              onChange={(event) => {
                void chooseGmVisibility(event.target.checked);
              }}
            />
            Show my rolls to players
          </label>
        )}
        {syncStyle && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saveStyle();
            }}
          >
            <label>
              My dice color
              <input
                type="color"
                value={choice.color}
                onChange={(event) => {
                  setChoice({ ...choice, color: event.target.value });
                }}
              />
            </label>
            {dieFaces.map(({ key, value }) => (
              <label key={key}>
                d20 text for {value}
                <input
                  type="text"
                  className="campaign-die-face"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={maximumFaceLength}
                  placeholder={value}
                  value={choice[key]}
                  onChange={(event) => {
                    setChoice({ ...choice, [key]: event.target.value });
                  }}
                />
              </label>
            ))}
            <button
              className="button secondary"
              type="submit"
              disabled={busy || !changed || !reachable}
            >
              Save dice settings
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
                {entry.secret && <em className="campaign-roll-secret"> · Secret</em>}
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
