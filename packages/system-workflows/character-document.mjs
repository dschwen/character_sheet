import { z } from "zod";

/**
 * The saved form of a character of a system whose package declares its `document`. The package's
 * rules check the build and the state when they evaluate it.
 * @param {{ systemId: string, edition: string, schemaVersion: string }} system
 */
export function characterDocumentShape({ systemId, edition, schemaVersion }) {
  return z
    .object({
      system: z.literal(systemId),
      edition: z.literal(edition),
      schemaVersion: z.literal(schemaVersion),
      id: z.string().min(1),
      name: z.string().trim().min(1).max(80),
      build: z.record(z.string(), z.unknown()),
      state: z.record(z.string(), z.number().int()),
    })
    .strict();
}

/** @typedef {z.infer<ReturnType<typeof characterDocumentShape>>} PackageCharacter */
