# A counter with a step

Category: CRUD

On the home page (`/`), build a counter:

- a number shown in `data-testid="count"`, starting at 0
- an input `data-testid="step"` (type number) holding the step, 1 by default
- a button `data-testid="inc"` that adds the step to the count, and `data-testid="dec"` that subtracts it
- a button `data-testid="reset"` that puts the count back to 0 (the step stays)
- the count never goes below 0: `dec` stops at 0
