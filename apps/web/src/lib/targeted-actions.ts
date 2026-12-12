import type { z } from "zod";
import type { targetedActionPresentation } from "../../../../packages/system-workflows/targeted-actions.mjs";

export type TargetedAction = z.infer<typeof targetedActionPresentation>;
