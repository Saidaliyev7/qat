# Attachments: show the chosen files

Category: forms

On the home page (`/`), build an attachments picker:

- a file input (`type="file"`, several files allowed) labelled `Attachments`, `data-testid="files"`.
- a list `data-testid="file-list"` with one `<li>` per accepted file, in the order chosen, with the text `<file name> (<size> KB)`, the size rounded **up** to whole kilobytes of 1024 bytes (a file of 1500 bytes is `2 KB`, one of 1024 bytes is `1 KB`).
- files larger than 1 MB (more than 1,048,576 bytes) are not accepted: they are not in `file-list`; instead a list `data-testid="file-errors"` has one `<li>` per rejected file with the text `<file name> is larger than 1 MB`. A file of exactly 1,048,576 bytes is accepted.
- `data-testid="file-count"` shows the number of accepted files: `No files selected`, `1 file selected`, `2 files selected`, ….
- choosing files again replaces the previous choice (the lists show only the new files).
- a button `data-testid="clear"` (text `Clear`) clears everything: both lists are empty, the count says `No files selected`, and the file input itself no longer holds any file.
