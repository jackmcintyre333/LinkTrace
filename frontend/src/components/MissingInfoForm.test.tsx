import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { freezeTime, makeConnection, nineAmIn } from "../test/fixtures";
import { MissingInfoForm } from "./MissingInfoForm";

vi.mock("../api/client", () => ({ api: { updateConnection: vi.fn() } }));
const updateConnection = vi.mocked(api.updateConnection);

const imported = makeConnection({
  status: "unknown",
  connected_on: "2026-06-01",
  missing_fields: ["status"],
});

function setup() {
  const onSaved = vi.fn();
  render(<MissingInfoForm connection={imported} submitLabel="Save" onSaved={onSaved} />);
  return { onSaved };
}

describe("MissingInfoForm follow-up", () => {
  freezeTime();
  beforeEach(() => {
    updateConnection.mockReset().mockResolvedValue(makeConnection());
  });

  it("asks when to follow up once Connected is chosen", async () => {
    setup();
    expect(screen.queryByRole("radio", { name: "6 months" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "12 months" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(updateConnection).toHaveBeenCalledWith("c1", {
      status: "connected",
      next_followup_at: nineAmIn(360),
    });
  });

  it("sends null for no reminder", async () => {
    setup();
    await userEvent.click(screen.getByRole("radio", { name: "Connected" }));
    await userEvent.click(screen.getByRole("radio", { name: "No reminder" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateConnection).toHaveBeenCalledWith("c1", { status: "connected", next_followup_at: null });
  });

  it("leaves the follow-up alone for other statuses", async () => {
    setup();
    await userEvent.click(screen.getByRole("radio", { name: "Pending" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateConnection).toHaveBeenCalledWith("c1", { status: "pending" });
  });
});
