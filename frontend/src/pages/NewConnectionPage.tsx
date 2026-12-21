import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { ConnectionForm } from "../components/ConnectionForm";
import { useOnboarding } from "../onboarding/OnboardingContext";
import { PageHeader } from "../components/ui";
import type { ConnectionCreate } from "../types";

export function NewConnectionPage() {
  const navigate = useNavigate();
  const tour = useOnboarding();

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <PageHeader
        back={{ to: "/connections", label: "People" }}
        title="Add a person"
        description="Only a name, email or LinkedIn is needed. Everything else can come later."
      />

      <div className="card p-5 sm:p-7">
        <ConnectionForm
          submitLabel="Add to ledger"
          onCancel={() => navigate(-1)}
          onFormChange={tour?.reportForm}
          onEnrich={async (url) => {
            const result = await api.enrichLinkedIn(url);
            return {
              first_name: result.first_name,
              last_name: result.last_name,
              email: result.email,
              phone_number: result.phone_number,
              linkedin_url: result.linkedin_url,
              job_title: result.job_title,
              company: result.company,
            };
          }}
          onSubmit={async (data: ConnectionCreate) => {
            const created = await api.createConnection(data);
            tour?.connectionCreated();
            navigate(`/connections/${created.id}`);
          }}
        />
      </div>
    </div>
  );
}
