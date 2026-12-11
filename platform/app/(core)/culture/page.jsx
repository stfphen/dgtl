import { PageHeader } from "../../../components/core/CoreUi";
import CultureWorkspace from "../../../components/culture/CultureWorkspace";
import { getCorePageContext } from "../../../lib/core/server";
import { cultureAiMode } from "../../../lib/culture/ai";
import { cultureTenantsForTeam } from "../../../lib/culture/http";
import { cultureDatabaseAvailable } from "../../../lib/culture/store";
import { canApproveCore, canWriteCore } from "../../../lib/permissions";
import "./culture.css";

export const metadata = { title: "Culture" };
export const dynamic = "force-dynamic";

export default async function CulturePage() {
  const { session, teamId } = await getCorePageContext();
  const tenants = (await cultureTenantsForTeam(teamId)).map(({ id, slug, name, configured, enabled, error }) => ({
    id,
    slug,
    name,
    configured,
    enabled,
    error
  }));

  return (
    <div className="core-page culture-page">
      <PageHeader
        eyebrow="DGTL Core · Create"
        title="Culture"
        description="Research what moved in the tenant's lane, score it for its audience, and turn the best of it into on-brand posts, quote cards and carousels. Nothing posts itself: every graphic waits for a person."
      />
      <CultureWorkspace
        tenants={tenants}
        caps={{ write: canWriteCore(session), approve: canApproveCore(session) }}
        status={{ database: cultureDatabaseAvailable(), aiMode: cultureAiMode() }}
      />
    </div>
  );
}
