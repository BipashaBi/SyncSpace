# Evaluating SyncSpace

This guide maps six interview checks to code and experiments. The examples use a disposable local database. The [README](../README.md) covers startup and contains the architecture diagram.

## What to inspect

| Check | Implementation | Reproduce |
| --- | --- | --- |
| Concurrent state | Lexical binds the structured body to Yjs. The title is collaborative text. A server-created root prevents each joining client from inventing an initial paragraph. | From `backend`, run `npm test`. Ten concurrent insertions are applied in both orders, with duplicates. Both results must match and contain every marker once. |
| Disconnect and recovery | [RoomProvider](../frontend/src/components/RoomProvider.ts) persists unconfirmed updates by username and document, reacts to connectivity changes, and merges fresh state on reconnect. [Go rooms](../backend/rooms.go) send pings, enforce deadlines and stop stalled writers. | From `loadtest`, run `npm run browser`. One context loses its network for 30 seconds. A separate check leaves the page and reopens it before an edit is acknowledged. |
| Persistence and batching | The [worker](../backend/crdt.mjs) calculates a validated Yjs snapshot. The [MongoDB update](../backend/mongo.go) checks the previous revision, updates the metadata and increments the revision atomically. | Run `npm start` in `loadtest`. It submits 12 concurrent edits and asserts that the number of committed revisions is positive and less than the number of edits. |
| Multi-user correctness | [Protocol test](../loadtest/loadtest.js) checks exact replicated text, length, multiplicity and reopening. [Browser test](../loadtest/browser.mjs) checks three isolated users, online and offline edits, and identical text after reload. | Run `npm test` from `loadtest`. A failing assertion returns a nonzero exit status. |
| Security and isolation | [Sessions](../backend/auth.go), [document permissions](../backend/models.go), WebSocket membership, origin rules, server-generated presence and schema checks cover distinct boundaries. | The protocol test tries an unrelated account, a viewer write, a forged origin, an invalid tag and an expired session. The browser tests cover access downgrade, revocation and paste behavior. |
| Trade-offs | The [README](../README.md) traces an edit and explains single-instance coordination, full snapshots, offline limits and access revocation. | Stop the local backend and restart it. Sign in again with the same account. Compare the persisted document to the last acknowledged state. |

## Observations from local checks

The following examples come from earlier local tests using Go, MongoDB and Chromium. Throughput depends on the workload and environment. The tests generate different client IDs on every run, so segment ordering may vary.

- **Same-line conflict.** Three separate accounts inserted independent strings after the same text. All three produced `Shared line. [green] [red] [blue]` in one run, and each token appeared once.
- **Network interruption.** One context added a paragraph while disconnected. Another edited the original line. Both changes appeared after reconnection, and all three reloaded documents matched. The test also verified a pending IndexedDB entry before navigating away and recovering it.
- **Batching.** Twelve authenticated sockets edited one shared paragraph. All twelve markers reached every replica and MongoDB advanced by one revision in the measured run. This counts document writes using the revision field. It does not count account creation or total database operations.
- **Access.** A stranger saw no document in their list and could not open the document or upgrade the socket. A viewer's attempted write left the revision unchanged. Removing an editor and logging out each closed the affected live socket. A new connection using revoked access was denied.
- **Editor behavior.** A template retained its heading structure and three list items. Bold and Georgia formatting survived reload. A simulated paste included both HTML and plain text. Only literal text was stored and no HTML element was created from that clipboard payload.

## Five-minute demonstration

1. Open the app as two different accounts in separate browser profiles. Copy a private document link before inviting the other person. Show that the other account cannot open it.
2. Grant **Can edit**. Both profiles should now see the document. Type different words at the same position and show both results.
3. Take one profile offline, type a new paragraph, and edit the other profile. Reconnect the first profile. After **Saved**, reload both and compare.
4. Switch the second account to **Can view**, then remove it. Explain why disabling the toolbar alone would be insufficient. The server also checks the role when a frame arrives and before it commits.
5. Open the automated test files and point to the equality, multiplicity, storage revision and authorization assertions.

## Questions worth preparing for

**Why Yjs?** Giving edits stable identities and merging operations allows concurrent inserts at one position and duplicate delivery. Debouncing alone only changes the number of messages. It cannot merge two disconnected versions. The library supplies the merge algorithm. SyncSpace implements the provider, persistence boundary, lifecycle and permissions.

**What happens if the server commits but the confirmation is lost?** The sender still has its queued update. Reconnecting obtains the committed snapshot and resends the original change. Yjs does not insert the same character twice. A retry can still cost another database write.

**Why a worker when the API uses Go?** The worker uses the same Yjs implementation as the editor, so the server can validate and checkpoint structured updates. It reads and writes a local pipe and has no public listener. The extra process requires Node.js, copies snapshots across the pipe and serializes requests. For larger rooms, profile the worker before changing the architecture.

**Why acknowledge after storage?** A remote user never depends on a change the server has only held in RAM. The cost is that peers wait for the batching window, validation and database write. Local typing remains immediate.

**What does this suite leave unproven?** These are specific examples and regression checks. They do not cover every overlapping deletion, concurrent formatting operation, browser, hostile input, long outage or multi-region failure. A future suite should fuzz edit sequences, simulate database failures and measure tail latencies with large documents.

## Additional workspace checks

- Run `npm run suite` from `loadtest` with the application running. This checks persistence of the selected color theme, creates one file of each type, downloads PDF, PowerPoint and Excel files, and tests anonymous viewing and revocation for each file in an isolated browser. It verifies saved slide content, keyboard presentation controls, multi-cell paste, a calculated total of 324, and formatting after reload.
- Run `node --experimental-strip-types --test grid.test.mjs` from `loadtest` with Node.js 22.12 or later for arithmetic precedence, ranges, circular references, division by zero and rejection of unsupported external functions.
- Run `npm test` from `backend` for concurrent slide title edits, the last-slide constraint, independent spreadsheet updates and invalid cell rejection. Cell values use per-cell conflict resolution. Concurrent updates to distinct cells survive. Characters inside one cell do not merge.
- `go test ./...` from `backend` includes OAuth tests with a local mock provider. Set `MONGO_TEST_URI` to a disposable MongoDB instance to also verify session creation and the same username across two simulated sign-ins. That test uses a randomly named temporary database. See [Google setup](GOOGLE.md) for live verification.
- In the local export check, PDF text extraction returned the template title, headings and body. PowerPoint slide XML contained both slide titles and the text on each slide. The Excel file contained three row calculations and a SUM formula at D5. These checks do not guarantee layout fidelity in every desktop application.

Only an owner may enable a view link. The token travels in a URL fragment and is submitted in the body of a separate snapshot request. The server never accepts it as a WebSocket credential. This read-only route is the explicit exception to the usual signed-in access rule. Revoking the link stops future reads, while already opened copies remain available to their recipients.

## Profile and security checks

Run `npm run settings` from `loadtest` with a local disposable stack. The browser test checks private profile data, photo processing, field validation, stale updates across browser profiles, mobile layouts and sign-out behavior. It checks that session handles differ from cookie secrets, users cannot revoke another account’s sessions, a remote editor disconnects, and an old password stops working after replacement.

Run `MONGO_TEST_URI=mongodb://127.0.0.1:27017 go test -race ./...` from `backend` with a disposable MongoDB instance available. The settings test uses a local mock OAuth server to check session-bound confirmation, incorrect password handling, unique Google ownership, explicit linking, sign-in after linking, unlinking and first-password setup. Live consent requires actual client credentials. A username change, email verification, password recovery and two-factor authentication are outside these checks.

## Appearance checks

Run `npm run appearance` in `loadtest` against a disposable local stack. The browser checks all eight presets, system color changes, light and dark overrides, theme previews, editing, deletion and reset. It tests text size, spacing, contrast, motion, small screens and document typography. It also exercises account isolation, tab synchronization, a separate browser session, invalid colors, stale writes and a failed save followed by a retry. Set `SCREENSHOTS=1` to update the four appearance images in this directory.

Run `go test -run TestAppearanceOptions` in `backend` to check option values, custom palette validation and the eight-theme limit without a database.

With frontend dependencies installed, use Node 22.12 or newer to run `node --experimental-strip-types --test appearance-colors.test.mjs` from `loadtest`. The checks cover the main text, muted text, links, placeholders, alerts and primary button labels on the generated backgrounds in both modes. They test the eight presets and 144 additional accent and background combinations at 4.5∶1 in normal mode and 7∶1 in higher contrast mode. These color checks cover the generated palette and do not certify the entire application for accessibility.

## Editor preference checks

From `loadtest`, run `npm run editor-preferences` with a disposable local stack and Chromium. This test changes account settings and creates sample files. It checks private preference records, independent revisions, stale and invalid requests, mobile layout, the in-file dialog, document typography, page size and print styles, focus mode, spell check, slide navigation, formula display, gridlines, Enter behavior and resetting preferences. Set `SCREENSHOTS=1` to refresh the four preference screenshots or set `EXPORT_DIR` to save a PDF of the sample document for inspection. Run `go test -run TestEditorPreferences` from `backend` for server-side option validation.

## Notification, sharing, storage, accessibility and help checks

Run `npm run options` in `loadtest` against a disposable local stack. Two accounts exercise invitations, public links, storage, uploads, trash, restoration, viewer restrictions, comments, mentions, notification filtering, keyboard controls, accessibility and help. The test never submits feedback or sends email. For database-backed expiration and ownership checks, set `MONGO_TEST_URI` and run `go test -race ./...` in `backend`. The test creates and removes its own temporary database.
