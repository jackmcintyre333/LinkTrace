import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { ConnectionForm } from "../components/ConnectionForm";
import type { ConnectionCreate } from "../types";

export function NewConnectionPage() {
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Add connection</h1>
        <p className="mt-1 text-slate-500">
          Build your network with contact details, notes, and follow-up reminders.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <ConnectionForm
          submitLabel="Create connection"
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
            navigate(`/connections/${created.id}`);
          }}
        />
      </div>
    </div>
  );
}
