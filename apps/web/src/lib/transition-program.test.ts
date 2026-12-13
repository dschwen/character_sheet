import { describe, expect, it } from "vitest";
import { loadTransitions } from "../../../../packages/system-workflows/transition-program.mjs";

const refuel = {
  trace: "refuel",
  request: {
    type: "record",
    fields: {
      fuel: { type: "integer", min: 1 },
      crew: { type: "list", of: { type: "text" }, default: [] },
    },
  },
  checks: [
    { $when: "=room < request.fuel", code: "TANK_FULL", message: "Too much.", paths: ["fuel"] },
    {
      $each: "=request.crew",
      $value: [{ $when: "=!(item in ship.crew)", code: "UNKNOWN", message: "=item", paths: [] }],
    },
  ],
  changes: [
    {
      path: ["tank", "fuel"],
      value: "=ship.tank.fuel + request.fuel",
      reason: "Refuel.",
      operation: "refuel",
      inputs: "=[request.fuel]",
      sources: [],
    },
    {
      $when: "=next.tank.fuel == ship.tank.size",
      changes: [
        {
          path: ["warning"],
          remove: true,
          reason: "The tank is full.",
          operation: "clear",
          inputs: [],
          sources: [],
        },
        {
          path: ["pods", "left", "ready"],
          value: true,
          reason: "Ready the pod.",
          operation: "ready",
          inputs: [],
          sources: [],
        },
      ],
    },
  ],
  result: { ship: "=next", fits: "=applicable" },
};
const load = (transition: object = refuel) =>
  loadTransitions(
    {
      parts: [
        { definitions: { room: "=ship.tank.size - ship.tank.fuel" } },
        { transitions: { refuel: transition } },
      ],
    },
    { inputs: ["ship"], document: "ship" },
  );
const ship = {
  tank: { fuel: 2, size: 5 },
  crew: ["Ada"],
  warning: "low",
  pods: [
    { id: "right", ready: false },
    { id: "left", ready: false },
  ],
};

describe("package transitions", () => {
  it("applies changes in order, traces them and leaves the document alone", () => {
    const before = structuredClone(ship);
    const result = load().propose("refuel", { ship }, { fuel: 3 });
    expect(result).toMatchObject({ applicable: true, fits: true, validations: [] });
    expect(result.changes.map(({ path, before, after }) => [path, before, after])).toEqual([
      ["tank.fuel", 2, 5],
      ["warning", "low", null],
      ["pods.left.ready", false, true],
    ]);
    expect((result as { ship?: unknown }).ship).toEqual({
      tank: { fuel: 5, size: 5 },
      crew: ["Ada"],
      pods: [
        { id: "right", ready: false },
        { id: "left", ready: true },
      ],
    });
    expect(result.traces["refuel.tank.fuel"]).toMatchObject({
      result: 5,
      nodes: [{ id: "refuel.tank.fuel.apply", operation: "refuel", inputs: [3] }],
    });
    expect(ship).toEqual(before);
  });

  it("skips a group whose condition fails after the changes before it", () => {
    const { changes } = load().propose("refuel", { ship }, { fuel: 1 });
    expect(changes.map(({ path }) => path)).toEqual(["tank.fuel"]);
  });

  it("changes nothing when a check fails", () => {
    const result = load().propose("refuel", { ship }, { fuel: 9, crew: ["Ada", "Bo"] });
    expect(result).toMatchObject({ applicable: false, changes: [], traces: {}, ship, fits: false });
    expect(result.validations).toEqual([
      {
        id: "tank_full-1",
        severity: "error",
        code: "TANK_FULL",
        message: { en: "Too much." },
        paths: ["fuel"],
      },
      { id: "unknown-2", severity: "error", code: "UNKNOWN", message: { en: "Bo" }, paths: [] },
    ]);
  });

  it.each([{}, { fuel: 0 }, { fuel: 1.5 }, { fuel: 1, extra: true }, { fuel: 1, crew: "Ada" }])(
    "rejects the malformed request %j",
    (request) => {
      expect(() => load().propose("refuel", { ship }, request)).toThrow();
    },
  );

  it("rejects unknown names, places and transitions", () => {
    expect(() => load({ ...refuel, checks: ["=missing"] })).toThrow("unknown name missing");
    expect(() => load().propose("launch", { ship }, {})).toThrow("no transition launch");
    const [change] = refuel.changes;
    const lost = { ...refuel, changes: [{ ...change, path: ["pods", "rear", "ready"] }] };
    expect(() => load(lost).propose("refuel", { ship }, { fuel: 1 })).toThrow("no entry rear");
  });
});
