import { describe, expect, it } from "vitest";
import { loadGuidedForms } from "../../../../packages/system-workflows/guided-form.mjs";
import type { FormField } from "./creation-form";
import { guidedFormModel } from "./guided-form-model";

// An invented system, so the runtime cannot depend on a real one.
const source = {
  definitions: {
    crews: { pilots: ["dive", "loop", "glide"], cooks: ["bake", "fry"] },
    offered: "=crews[draft.crew]",
  },
  actions: {
    chooseCrew: [{ $require: "=clicked in keys(crews)" }, { crew: "=clicked" }, { $run: "fill" }],
    fill: [{ tricks: "=fill(draft.tricks, offered, 2)" }],
    set: { parameters: ["key"], steps: [{ $assign: "={[key]: value}" }] },
    reset: [{ $restart: { crew: "=draft.crew" } }],
  },
  forms: {
    join: {
      start: [{ crew: "=options.crew ?? 'pilots'", name: "", tricks: [] }, { $run: "fill" }],
      issues: [{ $when: "=draft.name == ''", $value: "Enter a name." }],
      resultIssues: "=result.problems",
      form: {
        title: "Join a crew",
        issues: "=issues",
        steps: [
          {
            id: "crew",
            label: "Crew",
            fields: [
              {
                id: "name",
                type: "text",
                label: "Name",
                value: "=draft.name",
                action: ["set", "name"],
              },
              {
                id: "crew",
                type: "choices",
                label: "Crew",
                selected: "=[draft.crew]",
                options: "=keys(crews).map(id => {id: id, label: id.title()})",
                action: ["chooseCrew"],
              },
            ],
          },
        ],
      },
      document: { name: "=draft.name", tricks: "=draft.tricks" },
    },
  },
};

const form = loadGuidedForms(source, { functions: {} }).form("join");

describe("forms described by package data", () => {
  it("refills dependent choices in the order the action lists", () => {
    const draft = form.start({});
    expect(draft).toEqual({ crew: "pilots", name: "", tricks: ["dive", "loop"] });
    const cooks = form.act(draft, "chooseCrew", { clicked: "cooks" });
    expect(cooks.tricks).toEqual(["bake", "fry"]);
    expect(draft.tricks).toEqual(["dive", "loop"]);
  });

  it("ignores an action whose requirement fails", () => {
    const draft = form.start({});
    expect(form.act(draft, "chooseCrew", { clicked: "robots" })).toEqual(draft);
  });

  it("restarts with the same form", () => {
    const draft = form.act(form.start({ crew: "cooks" }), "set", { value: "Ada", args: ["name"] });
    expect(draft.name).toBe("Ada");
    expect(form.act(draft, "reset")).toEqual(form.start({ crew: "cooks" }));
  });

  it("reports the draft's problems and those of its evaluation", () => {
    const draft = form.start({});
    expect(form.issues(draft)).toEqual(["Enter a name."]);
    expect(form.resultIssues(draft, {}, { problems: ["Too many tricks."] })).toEqual([
      "Too many tricks.",
    ]);
    expect(form.document({ ...draft, name: "Ada" }, {})).toEqual({
      name: "Ada",
      tricks: ["dive", "loop"],
    });
  });

  it("connects each field to its action", () => {
    let draft = form.start({});
    const describeForm = () =>
      guidedFormModel(form.form(draft, {}, undefined, form.issues(draft)), (action, input) => {
        draft = form.act(draft, action, input);
      });
    const field = (id: string): FormField | undefined =>
      describeForm().steps[0]?.fields.find((candidate) => candidate.id === id);
    const name = field("name");
    if (name?.type === "text") name.change("Ada");
    const crew = field("crew");
    if (crew?.type === "choices") crew.change(["cooks"], "cooks");
    expect(draft).toEqual({ crew: "cooks", name: "Ada", tricks: ["bake", "fry"] });
    expect(describeForm().issues).toEqual([]);
  });

  it("rejects a field the form component cannot show", () => {
    expect(() =>
      guidedFormModel(
        {
          title: "Broken",
          issues: [],
          steps: [{ id: "a", label: "A", fields: [{ id: "b", type: "dial", label: "B" }] }],
        },
        () => undefined,
      ),
    ).toThrow();
  });
});
