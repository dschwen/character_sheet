// The site cannot read the package directory, so this lists the files that describe its rules.
import catalogs from "./catalogs.json" with { type: "json" };
import recovery from "./recovery.json" with { type: "json" };
import conditions from "./conditions.json" with { type: "json" };
import gear from "./gear.json" with { type: "json" };
import inventory from "./inventory.json" with { type: "json" };
import character from "./character.json" with { type: "json" };
import evaluation from "./evaluation.json" with { type: "json" };
import attacks from "./attacks.json" with { type: "json" };
import features from "./features.json" with { type: "json" };
import advancement from "./advancement.json" with { type: "json" };
import subclasses from "./subclasses.json" with { type: "json" };
import progression from "./progression.json" with { type: "json" };
import paragon from "./paragon.json" with { type: "json" };
import build from "./build.json" with { type: "json" };
import targeted from "./targeted.json" with { type: "json" };

export default {
  parts: [
    catalogs,
    gear,
    inventory,
    character,
    conditions,
    recovery,
    evaluation,
    attacks,
    features,
    advancement,
    subclasses,
    progression,
    paragon,
    build,
    targeted,
  ],
};
