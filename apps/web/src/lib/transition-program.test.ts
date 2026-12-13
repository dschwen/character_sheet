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

  it("lets a check see the issues before it and leaves out optional values", () => {
    const transition = {
      ...refuel,
      request: {
        type: "record",
        fields: { ...refuel.request.fields, flow: { type: "number", min: 0.5, optional: true } },
      },
      checks: [
        ...refuel.checks,
        {
          $when: "=issues.length == 0 && (request.flow ?? 0) > 2",
          code: "FAST",
          message: "",
          paths: [],
        },
      ],
    };
    const codes = (request: object) =>
      load(transition)
        .propose("refuel", { ship }, request)
        .validations.map(({ id }) => id);
    expect(codes({ fuel: 1 })).toEqual([]);
    expect(codes({ fuel: 1, flow: 2.5 })).toEqual(["fast-1"]);
    expect(codes({ fuel: 9, flow: 2.5 })).toEqual(["tank_full-1"]);
    expect(() => codes({ fuel: 1, flow: 0.1 })).toThrow();
  });

  it("accepts a list of changes and explains settled results", () => {
    const [, group] = refuel.changes;
    const { traces, changes } = load({
      ...refuel,
      checks: [],
      changes: ["=[]", ...(group?.changes?.map((change) => [change]) ?? [])],
      result: {
        traces: [{ id: "bill", operation: "price", inputs: [3], result: 12, sources: ["p1"] }],
      },
    }).propose("refuel", { ship }, { fuel: 3 });
    expect(changes).toHaveLength(2);
    expect(traces.bill).toEqual({
      id: "bill",
      result: 12,
      nodes: [{ id: "bill.settle", operation: "price", inputs: [3], output: 12 }],
      sourceReferences: ["p1"],
    });
  });

  it("rejects unknown names, places and transitions", () => {
    expect(() => load({ ...refuel, checks: ["=missing"] })).toThrow("unknown name missing");
    expect(() => load().propose("launch", { ship }, {})).toThrow("no transition launch");
    const [change] = refuel.changes;
    const lost = { ...refuel, changes: [{ ...change, path: ["pods", "rear", "ready"] }] };
    expect(() => load(lost).propose("refuel", { ship }, { fuel: 1 })).toThrow("no entry rear");
  });
});

describe("resolutions", () => {
  const docking = {
    request: {
      type: "record",
      fields: {
        pod: { type: "text" },
        cleared: { type: "confirmed" },
        speed: { type: "integer", default: 2 },
      },
    },
    checks: [
      "=crewChecks",
      { $when: "=request.speed > 5", message: "=`Slow down from ${request.speed}.`" },
    ],
    result: { pod: "=request.pod", speed: "=request.speed", crew: "=ship.crew.length" },
  };
  const { resolve } = loadTransitions(
    {
      parts: [
        {
          definitions: {
            crewChecks: [{ $when: "=ship.crew.length == 0", message: "Nobody is aboard." }],
          },
          resolutions: { docking },
        },
      ],
    },
    { inputs: ["ship"], document: "ship" },
  );
  const request = { pod: "left", cleared: true };

  it("answers a checked request", () => {
    expect(resolve("docking", { ship: { crew: ["Ann"] } }, request)).toEqual({
      pod: "left",
      speed: 2,
      crew: 1,
    });
  });
  it("refuses with the first reason, including those of a shared list", () => {
    const fast = { ...request, speed: 9 };
    expect(() => resolve("docking", { ship: { crew: [] } }, fast)).toThrow(/^Nobody is aboard\.$/);
    expect(() => resolve("docking", { ship: { crew: ["Ann"] } }, fast)).toThrow(
      /^Slow down from 9\.$/,
    );
  });
  it("requires confirmations and known fields", () => {
    const ship = { crew: ["Ann"] };
    expect(() => resolve("docking", { ship }, { ...request, cleared: false })).toThrow();
    expect(() => resolve("docking", { ship }, { ...request, port: 1 })).toThrow();
    expect(() => resolve("undocking", { ship }, request)).toThrow(/no resolution undocking/);
  });
});

describe("evaluation steps", () => {
  const parts = [
    {
      definitions: { "double(value)": "=value * 2", hullNames: "=hulls.map(hull => hull.name)" },
      steps: {
        size: [
          {
            derive: "size",
            result: "=double(ship.length)",
            nodes: [{ id: "length", operation: "double", inputs: "=[ship.length, ship.gone]" }],
            sources: ["design"],
          },
          { $each: "=ship.notes", $as: "note", facts: "={[note]: true}" },
        ],
        refit: [
          {
            $when: "=partial.facts.size > 5",
            derive: "size",
            extend: true,
            result: "=partial.facts.size + 1",
            nodes: [{ id: "refit", operation: "add", inputs: "=[partial.facts.size, 1]" }],
            sources: ["yard"],
            append: { hulls: "=hullNames" },
            set: { title: "=`Size ${partial.facts.size}`" },
          },
          {
            $when: "=partial.facts.size > 5",
            issue: { code: "TOO_LARGE", message: "Too large.", paths: ["length"] },
          },
        ],
      },
      evaluation: {
        start: { hulls: ["first"] },
        steps: ["size", "refit"],
        result: "={...partial, size: double(partial.facts.size)}",
      },
    },
  ];
  interface Hull {
    name: string;
  }
  const load = (program: unknown[] = parts) =>
    loadTransitions(
      { parts: program },
      { inputs: ["ship", "hulls"], lasting: ["hulls"], document: "ship", functions: {} },
    );
  const ship = { length: 3, notes: ["fast"] };
  const hulls: Hull[] = [{ name: "oak" }];

  it("builds a sheet in which later steps see earlier results", () => {
    const { evaluate } = load();
    const expected = {
      facts: { size: 7, fast: true },
      values: { size: { value: 7, traceId: "size" } },
      traces: {
        size: {
          id: "size",
          result: 7,
          nodes: [
            { id: "size.length", operation: "double", inputs: [3, null], output: 6 },
            { id: "size.refit", operation: "add", inputs: [6, 1], output: 7 },
          ],
          sourceReferences: ["design", "yard"],
        },
      },
      hulls: ["first", "oak"],
      title: "Size 6",
      size: 14,
      validations: [
        {
          id: "too_large-1",
          code: "TOO_LARGE",
          severity: "error",
          message: { en: "Too large." },
          paths: ["length"],
        },
      ],
    };
    expect(evaluate({ ship, hulls })).toEqual(expected);
    // The next sheet starts anew.
    expect(evaluate({ ship, hulls })).toEqual(expected);
  });

  it("drops values kept from a lasting input when it changes", () => {
    const { evaluate } = load();
    expect(evaluate({ ship, hulls })).toMatchObject({ hulls: ["first", "oak"] });
    expect(evaluate({ ship, hulls: [{ name: "pine" }] })).toMatchObject({
      hulls: ["first", "pine"],
    });
  });

  it("refuses an evaluation that does not fit its steps", () => {
    const evaluationOf = (steps: string[]) => ({ evaluation: { start: {}, steps, result: 1 } });
    const lost = { steps: { lost: [{ append: { gone: [1] } }] } };
    expect(() => load([{ ...lost, ...evaluationOf(["lost"]) }]).evaluate({})).toThrow(
      "The sheet has no list gone.",
    );
    expect(() => load([lost])).toThrow("The evaluation must run step lost once.");
    expect(() => load([evaluationOf(["size"])])).toThrow("The package has no step size.");
    expect(() => load([...parts, evaluationOf(["size"])])).toThrow("more than one evaluation");
    expect(() => load([{}]).evaluate({})).toThrow("The package has no evaluation.");
  });
});
