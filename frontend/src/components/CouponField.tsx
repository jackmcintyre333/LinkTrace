import { useState } from "react";

/** Hidden behind a link so most people, who have no code, don't stop to look for one. */
export function CouponField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [opened, setOpened] = useState(false);
  if (!opened && value === "") {
    return (
      <button type="button" onClick={() => setOpened(true)} className="link text-sm">
        Have a coupon code?
      </button>
    );
  }
  return (
    <div>
      <label htmlFor="coupon" className="label">
        Coupon code
      </label>
      <input
        id="coupon"
        type="text"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={64}
        autoFocus={value === ""}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="input"
      />
    </div>
  );
}
