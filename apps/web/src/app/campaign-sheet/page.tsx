import { CampaignSheet } from "../../components/campaign-sheet";
import { campaignRuleVersions, loadCampaignSystems } from "../../../scripts/campaign-rules.mjs";
import { loadRulesPackages } from "../../lib/server-data";

export default function CampaignSheetPage() {
  const systems = loadCampaignSystems();
  return (
    <CampaignSheet
      rulesPackages={loadRulesPackages()}
      bundleDigests={Object.fromEntries(
        Object.entries(systems).map(([system, rules]) => [
          system,
          campaignRuleVersions<{ bundleDigest: string }>(rules).map(
            ({ bundleDigest }) => bundleDigest,
          ),
        ]),
      )}
    />
  );
}
