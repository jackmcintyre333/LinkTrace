import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Choice } from "./ui";

describe("Choice", () => {
  it("reports the picked option", async () => {
    const onChange = vi.fn();
    render(
      <Choice
        name="fruit"
        legend="Fruit"
        value="apple"
        onChange={onChange}
        options={[
          { value: "apple", label: "Apple" },
          { value: "pear", label: "Pear" },
        ]}
      />,
    );

    expect(screen.getByRole("radio", { name: "Apple" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Pear" }));
    expect(onChange).toHaveBeenCalledWith("pear");
  });
});
