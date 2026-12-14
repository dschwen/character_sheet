"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { ApiError, campaignRequest } from "../lib/campaign-api";
import { submitCampaignCommand, type CampaignCommand } from "../lib/campaign-command";
import type { FormField } from "../lib/creation-form";
import type { TargetedAction } from "../lib/targeted-actions";
import { CreationForm } from "./creation-form";

const optionsSchema = z.object({
  choices: z.array(
    z.object({ value: z.number().int(), maximumTargets: z.number().int().positive() }),
  ),
  revision: z.number().int().positive(),
});

const targetsSchema = z.object({
  characters: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      revision: z.number().int().positive(),
    }),
  ),
});

function fill(template: string, values: Readonly<Record<string, string>>) {
  return template.replace(/\{(\w+)\}/g, (token, name: string) => values[name] ?? token);
}

export function TargetedActionDialog({
  data,
  path,
  actorId,
  actorName,
  viewerId,
  expectedRevision,
  preferredValue,
  onClose,
  onCommitted,
}: {
  data: TargetedAction;
  path: string;
  actorId: string;
  actorName: string;
  viewerId: string | undefined;
  expectedRevision: number;
  preferredValue: number;
  onClose: () => void;
  onCommitted: (message: string) => void;
}) {
  const [options, setOptions] = useState<
    z.infer<typeof optionsSchema> & z.infer<typeof targetsSchema>
  >();
  const [value, setValue] = useState(preferredValue);
  const [targets, setTargets] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [timing, setTiming] = useState(data.timing?.options[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<CampaignCommand>();
  const [error, setError] = useState("");
  const max = Math.min(
    options?.choices.find((choice) => choice.value === value)?.maximumTargets ?? 0,
    options?.characters.length ?? 0,
  );

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void campaignRequest(
      `${path}/characters/${encodeURIComponent(actorId)}/action-options?action=${encodeURIComponent(data.action)}`,
      undefined,
      signal,
    )
      .then((response) => {
        if (signal.aborted) return;
        const available = optionsSchema.extend(targetsSchema.shape).parse(response);
        if (available.revision !== expectedRevision) {
          setError("The acting character’s sheet changed. Let it refresh and reopen this action.");
          return;
        }
        setOptions(available);
        setValue(
          available.choices.some((choice) => choice.value === preferredValue)
            ? preferredValue
            : (available.choices[0]?.value ?? preferredValue),
        );
      })
      .catch((cause: unknown) => {
        if (!signal.aborted)
          setError(cause instanceof Error ? cause.message : "Could not load campaign targets.");
      });
    return () => {
      controller.abort();
    };
  }, [data.action, path, actorId, expectedRevision, preferredValue]);

  async function execute() {
    if (!options || busy) return;
    const chosen = options.characters.filter(({ id }) => targets.includes(id));
    const command = pending ?? {
      actionId: data.action,
      requestId: window.crypto.randomUUID(),
      ...(viewerId ? { expectedViewer: viewerId } : {}),
      actor: { id: actorId, revision: options.revision },
      targets: chosen.map(({ id, revision }) => ({ id, revision })),
      inputs: {
        [data.resource.input]: value,
        [data.confirmation.input]: true,
        ...(data.timing && { [data.timing.input]: timing }),
      },
    };
    setPending(command);
    setBusy(true);
    setError("");
    try {
      const response = await submitCampaignCommand(path, command);
      const receipt = z.record(z.string(), z.unknown()).parse(response);
      const details = Object.fromEntries(
        Object.entries(receipt).flatMap(([key, value]) =>
          typeof value === "number" || typeof value === "string" ? [[key, String(value)]] : [],
        ),
      );
      onCommitted(
        fill(data.success, {
          ...details,
          actor: actorName,
          targets: chosen.map(({ name }) => name).join(", "),
          value: String(value),
        }),
      );
    } catch (cause) {
      if (cause instanceof ApiError && cause.status < 500) setPending(undefined);
      setError(cause instanceof Error ? cause.message : "Unable to confirm the action.");
    } finally {
      setBusy(false);
    }
  }

  const available = Boolean(options?.choices.length && options.characters.length);
  const fields: FormField[] =
    options && available
      ? [
          {
            id: "cost",
            type: "select",
            label: data.resource.label,
            value: String(value),
            options: options.choices.map(({ value }) => ({
              id: String(value),
              label: fill(data.resource.option, { value: String(value) }),
            })),
            change: (next) => {
              setValue(Number(next));
            },
          },
          ...(data.timing
            ? [
                {
                  id: "timing",
                  type: "select" as const,
                  label: data.timing.label,
                  value: timing,
                  options: data.timing.options.map(({ id, label }) => ({ id, label })),
                  change: setTiming,
                },
              ]
            : []),
          {
            id: "targets",
            type: "choices",
            label: "Targets",
            layout: "checks",
            max,
            help: [`Choose up to ${String(max)} targets. ${data.info}`],
            options: options.characters.map(({ id, name }) => ({ id, label: name })),
            selected: targets,
            change: setTargets,
          },
          {
            id: "confirm",
            type: "choices",
            label: "Confirmation",
            layout: "checks",
            options: [{ id: "confirmed", label: data.confirmation.label }],
            selected: confirmed ? ["confirmed"] : [],
            change: (choice) => {
              setConfirmed(choice.length > 0);
            },
          },
        ]
      : [];
  return (
    <CreationForm
      model={{
        title: data.title,
        subtitle: actorName,
        closeLabel: data.close,
        steps: [{ id: "targets", label: "Action parameters", fields }],
        issues: [],
        status:
          error ||
          (!options
            ? "Loading campaign targets…"
            : !available
              ? fill(data.unavailable, { actor: actorName })
              : undefined),
        busy,
        lockFields: pending !== undefined,
        submitDisabled:
          !available || (!pending && (!confirmed || targets.length < 1 || targets.length > max)),
        submitLabel: pending && !busy ? data.retry : data.submit,
      }}
      onCancel={onClose}
      onComplete={() => {
        void execute();
      }}
    />
  );
}
