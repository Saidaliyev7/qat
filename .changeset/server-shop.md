---
'@qatjs/router': patch
'@qatjs/server': patch
'@qatjs/resume': patch
'@qatjs/toolchain': patch
'@qatjs/language': patch
'@qatjs/core': patch
---

A shop rendered wholly on the server (D337–D341). A guard's check is given where the navigation goes (`path`, `params`, `url`) and, on a server-rendered route, the request being answered; a route's `load` is given `request` there too — a guarded route can now be rendered for someone signed in. Resume where the browser's value is not the server's (a store kept in `localStorage`): a branch given to a component as its children shows the browser's arm, and a node claimed from the server's arm is moved under the parent it is put in. After a delta navigation a row of several nodes (qat/ui's Breadcrumb) keeps its order. A hover over the link to the page being shown prefetches nothing. `qatjs dev` serves its own `.qat/` again. `qatjs compress` trims the core of a build that resumes like any other (`units.json` has `renderer`). `qatjs check` says a link to no route plainly.
