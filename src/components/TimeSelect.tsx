import React from "react";
import { Select } from "./ui/Primitives";

/**
 * Saral samay dropdown — ghadi wala picker nahi.
 * Ghanta 1-12, minute 00/15/30/45, AM/PM.
 * value/onChange "HH:MM" (24 ghanta) me rehta hai, database vaise hi.
 * Purana minute in chaar se alag ho (jaise 2:40) to vo bhi suchi me
 * dikhega, taaki samay chupchaap badal na jaye.
 */
export const TimeSelect: React.FC<{
  value: string;
  onChange: (hhmm: string) => void;
  hi?: boolean;
  ariaLabel?: string;
}> = ({ value, onChange, hi = true, ariaLabel }) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(value || "");
  const h24 = m ? Number(m[1]) : null;
  const minute = m ? Number(m[2]) : null;
  const hour12 = h24 === null ? "" : String(h24 % 12 || 12);
  const ampm = h24 === null ? "" : h24 >= 12 ? "PM" : "AM";
  const minutes = [0, 15, 30, 45];
  if (minute !== null && !minutes.includes(minute)) minutes.push(minute);
  minutes.sort((a, b) => a - b);

  const emit = (h: string, min: string, ap: string) => {
    if (!h) return onChange("");
    let hh = Number(h) % 12;
    if ((ap || "AM") === "PM") hh += 12;
    onChange(
      `${String(hh).padStart(2, "0")}:${String(Number(min || 0)).padStart(2, "0")}`
    );
  };

  const selCls = "min-h-[44px] px-1.5 text-center";
  return (
    <div
      className="grid grid-cols-[1fr_1fr_1fr] gap-1.5"
      role="group"
      aria-label={ariaLabel || (hi ? "समय चुनिए" : "Choose time")}
    >
      <Select
        className={selCls}
        aria-label={hi ? "घंटा" : "Hour"}
        value={hour12}
        onChange={(e) =>
          emit(e.target.value, minute === null ? "0" : String(minute), ampm || "AM")
        }
      >
        <option value="">{hi ? "घंटा" : "Hour"}</option>
        {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </Select>
      <Select
        className={selCls}
        aria-label={hi ? "मिनट" : "Minute"}
        value={minute === null ? "" : String(minute)}
        onChange={(e) => emit(hour12, e.target.value, ampm || "AM")}
      >
        <option value="">{hi ? "मिनट" : "Min"}</option>
        {minutes.map((min) => (
          <option key={min} value={min}>
            {String(min).padStart(2, "0")}
          </option>
        ))}
      </Select>
      <Select
        className={selCls}
        aria-label="AM/PM"
        value={ampm}
        onChange={(e) =>
          emit(hour12, minute === null ? "0" : String(minute), e.target.value)
        }
      >
        <option value="">AM/PM</option>
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </Select>
    </div>
  );
};

export default TimeSelect;
