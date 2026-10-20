# Book a stay: check-out after check-in

Category: forms

On the home page (`/`), build a booking form with two date inputs (`type="date"`):

- labelled `Check-in`, `data-testid="start"`, and labelled `Check-out`, `data-testid="end"`. Both start empty.
- when both are set and the check-out is not after the check-in (the same day or earlier), `data-testid="range-error"` shows `Check-out must be after check-in`. It is not shown otherwise (also not while a date is missing).
- when both are set and the range is valid, `data-testid="nights"` shows the number of nights: `1 night`, `2 nights`, …. It is not shown otherwise.
- the check-out input's `min` attribute is the day after the check-in (for example `2026-06-11` for a check-in on `2026-06-10`) while a check-in is set.
- a button `data-testid="book"` (text `Book`), disabled unless the range is valid. Clicking it shows `data-testid="booked"` with `Booked <n> night(s) from <check-in> to <check-out>`, the dates as `YYYY-MM-DD`: for example `Booked 3 nights from 2026-06-10 to 2026-06-13`, or `Booked 1 night from …`.
