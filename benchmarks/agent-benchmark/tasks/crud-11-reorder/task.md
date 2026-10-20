# Reorder with up and down buttons

Category: CRUD

On the home page (`/`), show a playlist kept in the page (no API), in this order at first:
id 1 `Intro`, id 2 `Verse`, id 3 `Chorus`, id 4 `Bridge`, id 5 `Outro`.

- a list `data-testid="playlist"` with one `<li data-testid="track-<id>">` per track, in order,
  showing the track's name in `data-testid="name-<id>"`
- each `<li>` has a button `data-testid="up-<id>"` that swaps the track with the one above it, and a
  button `data-testid="down-<id>"` that swaps it with the one below it
- the first track's `up` button and the last track's `down` button are disabled (all the others
  are enabled), wherever the tracks have moved
- `data-testid="order"` shows the ids in the current order, separated by commas: `1,2,3,4,5` at
  first
