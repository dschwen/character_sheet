import { confirmCampaignRequest } from "./campaign-api";

export interface CampaignCommand {
  actionId: string;
  requestId: string;
  expectedViewer?: string;
  actor?: { id: string; revision?: number };
  targets?: { id: string; revision: number }[];
  encounterRevision?: number;
  inputs?: Record<string, unknown>;
}

export function submitCampaignCommand(path: string, command: CampaignCommand) {
  return confirmCampaignRequest(path + "/commands", { ...command });
}
