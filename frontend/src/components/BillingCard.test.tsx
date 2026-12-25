import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, downloadExport } from "../api/client";
import { redirectTo } from "../lib/redirect";
import { makeUser } from "../test/fixtures";
import { BillingCard } from "./BillingCard";

vi.mock("../api/client", () => ({ api: { openPortal: vi.fn() }, downloadExport: vi.fn() }));
vi.mock("../lib/redirect", () => ({ redirectTo: vi.fn() }));

describe("BillingCard", () => {
  beforeEach(() => {
    vi.mocked(api.openPortal).mockResolvedValue({ url: "https://billing.stripe.test/p" });
    vi.mocked(downloadExport).mockResolvedValue(undefined);
  });

  it("shows the founding plan and trial end", () => {
    render(
      <BillingCard
        user={makeUser({ subscription_status: "trialing", is_founding_member: true, trial_ends_at: "2027-01-29T15:00:00Z" })}
      />,
    );
    expect(screen.getByText("Founding member · $4.99/mo, locked in")).toBeInTheDocument();
    expect(screen.getByText(/Free trial ends/)).toHaveTextContent("Free trial ends Jan 29, 2027");
  });

  it("shows the regular plan and next charge", () => {
    render(
      <BillingCard user={makeUser({ subscription_status: "active", current_period_end: "2027-02-15T15:00:00Z" })} />,
    );
    expect(screen.getByText("LinkTrace · $7.99/mo")).toBeInTheDocument();
    expect(screen.getByText(/Next charge/)).toHaveTextContent("Next charge Feb 15, 2027");
  });

  it("says when a cancelled subscription ends", () => {
    render(
      <BillingCard
        user={makeUser({
          subscription_status: "active",
          cancel_at_period_end: true,
          current_period_end: "2027-02-15T15:00:00Z",
        })}
      />,
    );
    expect(screen.getByText(/Cancels on/)).toHaveTextContent("Cancels on Feb 15, 2027");
  });

  it("opens the billing portal", async () => {
    render(<BillingCard user={makeUser({ subscription_status: "active" })} />);
    await userEvent.click(screen.getByRole("button", { name: "Manage billing" }));
    expect(redirectTo).toHaveBeenCalledWith("https://billing.stripe.test/p");
  });

  it("downloads the data export", async () => {
    render(<BillingCard user={makeUser({ subscription_status: "canceled" })} />);
    await userEvent.click(screen.getByRole("button", { name: "Download my data (CSV)" }));
    expect(downloadExport).toHaveBeenCalled();
  });
});

describe("BillingCard edge cases", () => {
  it("shows no date line without a billing period, or for an ended subscription", () => {
    const { unmount } = render(<BillingCard user={makeUser({ subscription_status: "trialing", trial_ends_at: null })} />);
    expect(screen.queryByText(/Next charge|Cancels on|Free trial ends/)).toBeNull();
    unmount();
    render(<BillingCard user={makeUser({ subscription_status: "canceled", current_period_end: "2027-02-01T00:00:00Z" })} />);
    expect(screen.queryByText(/Next charge|Cancels on|Free trial ends/)).toBeNull();
  });

  it("shows errors, generic or not", async () => {
    vi.mocked(api.openPortal).mockRejectedValueOnce(new Error("Portal down")).mockRejectedValueOnce("x");
    render(<BillingCard user={makeUser()} />);
    const manage = screen.getByRole("button", { name: "Manage billing" });
    await userEvent.click(manage);
    expect(await screen.findByText("Portal down")).toBeInTheDocument();
    await userEvent.click(manage);
    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
  });
});
