import { describe, expect, it, vi } from "vitest";
import { loadSheetProgram } from "../../../../packages/system-workflows/sheet-program.mjs";
import { sheetBinder } from "./package-sheet";

// An invented system, so the runtime cannot depend on a real one.
const program = loadSheetProgram(
  {
    parts: [
      {
        definitions: { fuel: "=character.fuel", "label(id)": "=id.title()" },
        commands: {
          burn: {
            parameters: ["amount"],
            steps: [
              { $let: { left: "=fuel - amount" } },
              { $when: "=left < 0", $message: "Not enough fuel." },
              { $require: "=left >= 0" },
              { $save: { character: { fuel: "=left" }, message: "=`Burned ${amount}.`" } },
            ],
          },
          launch: [
            { $roll: { label: "Launch" }, $as: "result" },
            { $run: "burn", $with: ["=result.total"] },
            { $message: "Launched." },
          ],
          rename: [{ $message: "=`Renamed ${value}`" }],
          broken: [{ $message: "=fail('The hatch is open.')" }],
        },
        blocks: {
          tank: {
            type: "commands",
            fields: [
              { id: "amount", type: "integer", label: "Amount", value: 1, min: 1, max: 9 },
              { id: "name", type: "text", label: "Name", value: "", action: ["rename"] },
            ],
            commands: [
              {
                id: "burn",
                label: "=label('burn-fuel')",
                action: ["burn", "=controls.amount ?? 1"],
              },
              { id: "launch", label: "Launch", action: ["launch"] },
              { id: "broken", label: "Broken", action: ["broken"] },
            ],
          },
        },
      },
    ],
    summary: { type: "facts", values: [{ label: "Fuel", value: "=`${fuel}`" }] },
    inputs: {},
    quickActions: [],
  },
  { inputs: ["character", "controls"], effects: ["message", "save", "roll"] },
);

function open(fuel: number, values = {}, total = 2) {
  const sheet = program.open({ character: { fuel }, controls: values });
  const effects = {
    message: vi.fn<(value: unknown) => void>(),
    save: vi.fn<(value: unknown) => void>(),
    roll: vi.fn(() => Promise.resolve({ total })),
  };
  const change = vi.fn<(id: string, value: unknown) => void>();
  const report = vi.fn<(message: string) => void>();
  const content = sheetBinder({ sheet, effects, change, report }).content(sheet.block("tank"));
  if (content.type !== "commands") throw new Error("Expected commands.");
  const press = async (id: string) => {
    await content.commands.find((command) => command.id === id)?.run();
  };
  return { sheet, effects, change, content, press };
}

describe("sheets described by package data", () => {
  it("runs a button's command with its arguments", async () => {
    const { effects, content, press } = open(5, { amount: 3 });
    expect(content.commands[0]?.label).toBe("Burn Fuel");
    await press("burn");
    expect(effects.save).toHaveBeenCalledWith({ character: { fuel: 2 }, message: "Burned 3." });
    expect(effects.message).not.toHaveBeenCalled();
  });

  it("uses the result of a roll in later steps", async () => {
    const { effects, press } = open(5);
    await press("launch");
    expect(effects.save).toHaveBeenCalledWith({ character: { fuel: 3 }, message: "Burned 2." });
    expect(effects.message).toHaveBeenCalledWith("Launched.");
  });

  it("ends every command in progress when a requirement fails", async () => {
    const { effects, press } = open(1);
    await press("launch");
    expect(effects.save).not.toHaveBeenCalled();
    expect(effects.message.mock.calls).toEqual([["Not enough fuel."]]);
  });

  it("keeps a plain field's value and runs the command of any other field", () => {
    const { content, change, effects } = open(1);
    const [amount, name] = content.fields ?? [];
    if (amount?.type !== "integer" || name?.type !== "text") throw new Error("Wrong fields.");
    amount.change(4);
    name.change("Comet");
    expect(change.mock.calls).toEqual([["amount", 4]]);
    expect(effects.message).toHaveBeenCalledWith("Renamed Comet");
  });

  it("gives the player the reason without its place in the package", async () => {
    await expect(open(1).press("broken")).rejects.toThrow(/^The hatch is open\.$/);
  });

  it("rejects effects and commands that do not exist", () => {
    const load = (steps: unknown) =>
      loadSheetProgram(
        { parts: [{ commands: { test: steps } }], summary: {}, inputs: {}, quickActions: [] },
        { inputs: [], effects: ["message"] },
      );
    expect(() => load([{ $explode: true }])).toThrow("unknown effect $explode");
    expect(() => load([{ $run: "missing" }])).toThrow("cannot run missing");
    expect(() => loadSheetProgram({ parts: [] }, { inputs: ["keys"], effects: [] })).toThrow(
      "hides a function",
    );
    expect(() => load([{ $message: "=missing" }])).toThrow("unknown name missing");
  });
});
