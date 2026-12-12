import {
  creationOptions,
  creationValue,
  evaluateCreation,
  setCreationValue,
  type CreationField,
  type CreationValues,
  type CreationWorkflow,
} from "../../../../packages/system-workflows/creation.mjs";
import type { CreationFormModel, FormField, FormStep } from "./creation-form";
import { signed } from "./presentation";

function fieldModel(
  field: CreationField,
  workflow: CreationWorkflow,
  value: unknown,
  change: (value: unknown) => void,
  scoreCard: boolean,
  searchable: boolean,
): FormField {
  const base = { id: field.path, label: field.label };
  const text = typeof value === "string" ? value : "";
  switch (field.type) {
    case "text":
      return {
        ...base,
        type: "text",
        value: text,
        multiline: field.multiline,
        maxLength: field.maxLength,
        change,
      };
    case "integer": {
      const number = typeof value === "number" ? value : NaN;
      const presentation = scoreCard ? { appearance: "card" as const } : {};
      return field.select
        ? {
            ...base,
            ...presentation,
            type: "select",
            value: String(number),
            options: Array.from({ length: field.max - field.min + 1 }, (_, index) => {
              const option = index + field.min;
              const id = String(option);
              return { id, label: scoreCard ? signed(option) : id };
            }),
            change: (input) => {
              change(Number(input));
            },
          }
        : {
            ...base,
            ...presentation,
            type: "integer",
            value: number,
            min: field.min,
            max: field.max,
            change,
          };
    }
  }

  const options = creationOptions(workflow, field.catalog).map(({ id, label }) => ({
    id,
    label: label ?? id,
  }));
  if (field.type === "choice") {
    const available = options.some(({ id }) => id === text);
    return {
      ...base,
      type: "select",
      value: available ? text : "",
      options: available
        ? options
        : [{ id: "", label: "Choose an option", unavailable: "Required" }, ...options],
      change,
    };
  }

  const selected: unknown[] = Array.isArray(value) ? value : [];
  if (field.type === "multiple") {
    const choices = selected.filter((choice): choice is string => typeof choice === "string");
    if (!field.slots) {
      return {
        ...base,
        type: "choices",
        layout: "checks",
        showLabel: true,
        options: [
          ...options,
          ...choices
            .filter((id) => !options.some((option) => option.id === id))
            .map((id) => ({
              id,
              label: `${id.split(".").at(-1)?.replaceAll("-", " ") ?? id} (no longer available)`,
            })),
        ],
        selected: choices,
        max: field.max,
        searchable,
        change,
      };
    }
    return {
      ...base,
      type: "group",
      layout: "grid",
      fields: field.slots.map((label, index) => ({
        id: label,
        label,
        type: "select",
        disabled: index > choices.length,
        value: choices[index] ?? "",
        options: [
          ...(index >= field.min ? [{ id: "", label: "None" }] : []),
          ...options.map((option) => ({
            ...option,
            unavailable:
              choices.includes(option.id) && choices[index] !== option.id
                ? "Already selected"
                : undefined,
          })),
        ],
        change: (input) => {
          const next = [...choices];
          if (input) next[index] = input;
          else next.splice(index, 1);
          change(next);
        },
      })),
    };
  }

  const entries = selected.filter(
    (entry): entry is { name: string; rank: number } =>
      !!entry &&
      typeof entry === "object" &&
      "name" in entry &&
      typeof entry.name === "string" &&
      "rank" in entry &&
      typeof entry.rank === "number",
  );
  return {
    ...base,
    type: "group",
    layout: "grid",
    fields: options.map(({ id, label }) => ({
      id,
      label,
      type: "select",
      value: String(entries.find(({ name }) => name === id)?.rank ?? ""),
      options: [
        { id: "", label: "None" },
        ...field.ranks.map(({ value, label }) => ({ id: String(value), label })),
      ],
      change: (input) => {
        const next = entries.filter(({ name }) => name !== id);
        if (input) next.push({ name: id, rank: Number(input) });
        change(next);
      },
    })),
  };
}

export interface CreationNavigation {
  steps: readonly { id: string; label: string; sections: readonly string[] }[];
  cardFields: readonly string[];
  searchableFields?: readonly string[];
}

export interface DefinitionDraft {
  name: string;
  build: CreationValues;
}

export function describeCreation(
  workflow: CreationWorkflow,
  { name, build: draft }: DefinitionDraft,
  update: (change: (draft: DefinitionDraft) => DefinitionDraft) => void,
  presentation?: CreationNavigation,
  editing = false,
): CreationFormModel {
  const { issues, remaining } = evaluateCreation(workflow, draft);
  const title = editing ? workflow.editTitle : workflow.title;
  const nameField: FormField = {
    id: "name",
    label: "Character name",
    type: "text",
    value: name,
    required: true,
    maxLength: 80,
    change: (name) => {
      update((current) => ({ ...current, name }));
    },
  };
  const sections = workflow.sections.map((section): FormField => {
    const balances = (section.budgets ?? []).flatMap((id) => {
      const budget = workflow.budgets.find((budget) => budget.id === id);
      const balance = remaining[id];
      return budget && typeof balance === "number" ? [`${String(balance)} ${budget.label}`] : [];
    });
    return {
      id: section.id,
      label: section.label ?? "",
      type: "group",
      layout: "grid",
      appearance: section.collapsible ? "collapsible" : section.label ? "fieldset" : "plain",
      help: [
        ...(section.help ?? [])
          .filter(({ when }) => !when || creationValue(draft, when.path) === when.equals)
          .map(({ text }) => text),
        ...(balances.length ? [`Unspent: ${balances.join(" · ")}`] : []),
      ],
      fields: section.fields.map((field) =>
        fieldModel(
          field,
          workflow,
          creationValue(draft, field.path),
          (value) => {
            update((current) => ({
              ...current,
              build: setCreationValue(current.build, field.path, value),
            }));
          },
          presentation?.cardFields.includes(field.path) ?? false,
          presentation?.searchableFields?.includes(field.path) ?? false,
        ),
      ),
    };
  });

  const navigation = presentation?.steps.filter(
    ({ sections: ids }, index) => index === 0 || sections.some(({ id }) => ids.includes(id)),
  );
  const steps: FormStep[] =
    navigation?.length && !editing
      ? navigation.map(({ id, label, sections: ids }, index) => ({
          id,
          label,
          fields: [
            ...(index === 0 ? [nameField] : []),
            ...sections.filter((section) => ids.includes(section.id)),
            ...(index === navigation.length - 1
              ? sections.filter(
                  (section) => !navigation.some((step) => step.sections.includes(section.id)),
                )
              : []),
          ],
        }))
      : [{ id: "build", label: title, fields: [nameField, ...sections] }];
  if (steps.length > 1) {
    steps.push({
      id: "review",
      label: "Review",
      fields: [
        {
          id: "summary",
          label: name.trim() || "Unnamed character",
          type: "summary",
          entries: workflow.sections.flatMap((section) =>
            section.fields.flatMap((field) => {
              if (field.type !== "choice" && field.type !== "multiple") return [];
              const value = creationValue(draft, field.path);
              const options = creationOptions(workflow, field.catalog);
              const selected = options.filter(
                ({ id }) => id === value || (Array.isArray(value) && value.includes(id)),
              );
              return selected.length
                ? [
                    {
                      label: field.label,
                      value: selected.map(({ id, label }) => label ?? id).join(", "),
                    },
                  ]
                : [];
            }),
          ),
        },
      ],
    });
  }

  return {
    title,
    subtitle: workflow.subtitle,
    steps,
    submitLabel: editing ? "Save changes" : "Create character",
    issues: [
      ...(name.trim() ? [] : ["Enter a character name."]),
      ...issues.map(({ message }) => message),
    ],
  };
}
