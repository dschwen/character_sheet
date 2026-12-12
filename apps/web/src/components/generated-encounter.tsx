"use client";

import type {
  EncounterAnnouncement,
  EncounterBlock,
  EncounterFormField,
  EncounterPresentation,
} from "../lib/encounter-presentation";
import { FormFields } from "./creation-form";
import { SheetActions } from "./sheet-content";

function EncounterField({ field }: { field: EncounterFormField }) {
  const { id, type, label, value, change, options, ...limits } = field;
  const input = {
    name: id,
    ...(change
      ? {
          value: value ?? "",
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
            change(event.target.value);
          },
        }
      : { defaultValue: value }),
  };
  return (
    <label>
      {label}
      {type === "checkbox" ? (
        <input type="checkbox" name={id} required={limits.required} />
      ) : type === "select" ? (
        <select {...input} required={limits.required}>
          {options?.map((option) => (
            <option key={option.id} value={option.id} disabled={option.unavailable !== undefined}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={type}
          {...input}
          required={limits.required}
          min={limits.min}
          max={limits.max}
          maxLength={limits.maxLength}
        />
      )}
    </label>
  );
}

function Blocks({ blocks }: { blocks: readonly EncounterBlock[] }) {
  return blocks.map((block) => {
    switch (block.type) {
      case "text":
        return <p key={block.id}>{block.text}</p>;
      case "actions":
        return <SheetActions key={block.id} commands={block.actions} />;
      case "fields":
        return <FormFields key={block.id} fields={block.fields} />;
      case "group":
        return (
          <fieldset key={block.id}>
            <legend>{block.label}</legend>
            <Blocks blocks={block.blocks} />
          </fieldset>
        );
      case "form":
        return (
          <form
            key={block.id}
            onSubmit={(event) => {
              event.preventDefault();
              block.submit(new FormData(event.currentTarget));
            }}
          >
            {block.fields.map((field) => (
              <EncounterField key={field.id} field={field} />
            ))}
            {block.blocks && <Blocks blocks={block.blocks} />}
            <button
              type="submit"
              className={`button ${block.primary ? "primary" : "secondary"}`}
              disabled={block.disabled}
            >
              {block.label}
            </button>
            {block.actions && <SheetActions commands={block.actions} />}
          </form>
        );
      case "list": {
        const List = block.ordered ? "ol" : "ul";
        return (
          <List key={block.id} aria-label={block.label}>
            {block.items.map((item) => (
              <li key={item.id} aria-current={item.current ? "step" : undefined}>
                <span>{item.label}</span>
                {item.detail && <strong>{item.detail}</strong>}
                {item.blocks && <Blocks blocks={item.blocks} />}
              </li>
            ))}
          </List>
        );
      }
    }
  });
}

export function GeneratedEncounter({ presentation }: { presentation: EncounterPresentation }) {
  return (
    <section className="panel campaign-encounter" id={presentation.anchor}>
      <div className="panel-heading">
        <h3>{presentation.title}</h3>
      </div>
      <p role="status">{presentation.status}</p>
      {presentation.blocks.length > 0 && (
        <fieldset disabled={presentation.locked}>
          <Blocks blocks={presentation.blocks} />
        </fieldset>
      )}
      {presentation.error && <p role="alert">{presentation.error}</p>}
    </section>
  );
}

export function GeneratedCombatAnnouncement({
  announcement,
}: {
  announcement?: EncounterAnnouncement | undefined;
}) {
  if (!announcement) return null;
  return (
    <div className="campaign-combat-announcement">
      <div role="status" aria-live="polite" aria-atomic="true">
        <strong>In combat</strong>
        <span>{announcement.detail}</span>
      </div>
      {announcement.actions?.length || announcement.link ? (
        <div className="campaign-combat-actions">
          {announcement.actions && <SheetActions commands={announcement.actions} />}
          {announcement.link && (
            <a href={announcement.link.href} className="button secondary">
              {announcement.link.label}
            </a>
          )}
        </div>
      ) : null}
    </div>
  );
}
