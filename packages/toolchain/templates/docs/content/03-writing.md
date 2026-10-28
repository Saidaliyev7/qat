# Writing pages

A page is a Markdown file in `content/`.

## Add a page

Create `content/04-faq.md`:

```md
# Questions

## How do I reset my password?

From the sign-in page, choose "Forgot password".
```

It appears in the sidebar and in search, at `/faq`. The number orders the pages. The first page,
`01-…`, is the front page at `/`.

## What a page can hold

- Headings: `##` and `###` headings appear under "On this page".
- Lists, tables, links, **bold**, `code`, and fenced code blocks.
- Images: put the file in `public/` and write `![A description](/picture.png)`.

Raw HTML is turned off, so a page cannot break the site's layout or security.

## Change the look

Colours and type are tokens in `src/ui/theme/tokens.css`. The layout is in `src/app.css`.
