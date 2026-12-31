# SyncSpace

A collaborative workspace for documents, presentations and spreadsheets. React and TypeScript power the interface. Lexical handles rich text, Yjs merges edits, and Go manages accounts, access control, WebSockets and MongoDB. A local Node.js worker validates and merges Yjs updates.

![Workspace with three file types](docs/workspace.png)

[Sign in](docs/signin.png) · [Dark mode](docs/dark.png) · [Document](docs/editor.png) · [Presentation](docs/slides.png) · [Spreadsheet](docs/sheets.png) · [Sharing](docs/share.png) · [Phone layout](docs/workspace-mobile.png)

[Run and deploy](START-HERE.md) · [Google sign-in setup](docs/GOOGLE.md) · [Evaluation and testing](docs/EVALUATION.md) · [Lighthouse, accessibility and Agentic Browsing](docs/LIGHTHOUSE.md)

## Account settings

Click your avatar in the top-right corner of the workspace. The menu opens [My Profile](docs/profile.png), [Account & Security](docs/security.png), [Appearance](docs/appearance.png), [Editor Preferences](docs/editor-preferences.png), [Notifications](docs/notifications.png), [Privacy & Sharing](docs/privacy.png), [Storage](docs/storage.png), [Accessibility](docs/accessibility.png), [Help & About](docs/help.png) and **Sign out**.

- **My Profile** at `/settings/profile` lets you edit your display name, private contact email, bio and profile photo. Save changes to sync them to your account. Cancel discards the draft. The copy button copies your permanent username for invitations. It identifies the owner, permissions and local pending edits, so changing your profile leaves all three intact.
- **Account & Security** at `/settings/security` allows password changes, Google account linking and session management. A password change needs the current password. A Google-only account must verify its linked Google identity before setting its first password. A password is required before Google can be disconnected. See [Google setup](docs/GOOGLE.md) for the OAuth configuration.
- **Active sessions** shows the current sign-in and other browser sessions, with approximate browser and operating system labels. You can revoke a specific other session, or sign out of every device including this browser. Password or Google sign-in changes rotate your session and sign out all others. Revoking a session disconnects its live editors. Wait for **Saved** before intentionally signing out of a device with edits in progress.

Profile details are visible only to the account holder. Collaborators continue to see the sharing username. The contact email is not verified and cannot be used to sign in or reset a password. A profile picture is cropped and resized in the browser to 144 × 144 pixels, validated and re-encoded on the server. Only this small JPEG is saved in MongoDB. Existing users do not need a migration. If another tab saves a newer version, reload before editing again.

[Mobile profile](docs/profile-mobile.png) · [Mobile security](docs/security-mobile.png)

## Appearance

Open **Settings → Appearance** at `/settings/appearance`. Changes apply to your own workspace and editor controls. They leave shared content, slide themes and exported files unchanged.

- **Color mode** follows your device by default. Choose Light or Dark to override it. The toolbar button also sets an explicit mode. Select System to follow the device again.
- **Neutral** is the default theme. The workspace is grey, with a single blue accent for buttons, links and the cursor. Pages, toolbars and panels switch between white and charcoal. If you have a saved theme, select **Neutral** to switch. Sky Blue, Ocean, Mint, Forest, Peach, Rose, Honey and Graphite are still available.
- **Create theme** starts from the selected palette. Name it, choose an accent and two backgrounds with color pickers or six-digit hex codes, then check the light and dark previews. SyncSpace adjusts backgrounds and text for readability. **Save and use** adds the theme to your account. You can save up to eight custom themes. Select one under **My themes** to edit or delete it.
- **Text cursor** follows the blue accent in both Neutral modes. Other themes use their accent in light mode and a black cursor for white accents or dark mode. The browser controls blinking.
- **Interface** offers Inter, the system font, serif and monospace. Pick a small, standard or large text size and compact or comfortable spacing.
- **Accessibility** includes higher contrast and reduced motion. SyncSpace also respects the device’s reduced motion preference.
- **Reset appearance** restores the defaults and keeps your custom themes.

Wait for **Saved to account** before leaving. The same preferences load when you sign in on another device. Tabs on the same browser can refresh each other. Other devices check for changes on window focus. A failed save can be retried in the open tab. If another session saved a newer version, reload its settings before making further changes. The sign-in and anonymous view screens keep a separate light or dark preference in the browser.

[Sky Blue](docs/appearance.png) · [Mint in dark mode](docs/appearance-dark.png) · [Theme editor](docs/custom-theme.png) · [Phone layout](docs/appearance-mobile.png)

## Editor Preferences

Select your avatar and open **Editor Preferences** at `/settings/editor`. In an open file, use **Editor Preferences** in the footer. On smaller screens this is the sliders button. Use **Exit focus** or press Esc to restore the footer in focus mode. The in-file panel opens on the current file type.

| Editor | What you can personalize |
| --- | --- |
| Documents | Default font, font size, line spacing, page size, default zoom from 70% to 160%, outline on wide screens, focus mode, word count, reading time, collaborator cursors and the typing indicator. |
| Presentations | Show or hide slide thumbnails and choose whether Present starts on the current slide or the first slide. |
| Spreadsheets | Show gridlines, display formulas instead of results, and choose whether Enter moves down, moves right or stays in the same cell. Shift + Enter reverses movement. |

**Spell check** uses your browser’s dictionaries and language support. The switch applies to documents and presentations. The **Collaboration** controls only hide indicators on your screen. Others can still see your activity.

**Reading preferences** apply to your own screen. Text you format explicitly with the document toolbar keeps its font and size. Choose the default font option or the first size option to return selected text to inherited typography. Use the footer zoom buttons for temporary changes to the open document. Printing and PDF downloads use the original text sizes. **Page size** controls the width of the continuous editing canvas and the paper format for printing and PDF downloads. Choose A4 (default), A5, US Letter or US Legal. Your own printer or browser settings may override the print layout. Shared content and the way SyncSpace saves edits stay the same.

Changes save to your signed-in account. Wait for **Saved to account** before leaving. **Reset preferences** asks for confirmation before restoring all three editors. Appearance settings have their own revision and remain unchanged. A separate anonymous view uses standard editor settings.

[Document preferences](docs/editor-preferences.png) · [Presentation preferences](docs/presentation-preferences.png) · [Spreadsheet preferences](docs/spreadsheet-preferences.png) · [Phone layout](docs/editor-preferences-mobile.png)

## Notifications and comments

Open **Comments** in the footer of a private document, presentation or spreadsheet. Owners and editors can post a comment and mention an existing collaborator by typing @ followed by their username. Signed-in viewers can read the conversation. Viewer and editor links exclude private comments. Select **Refresh** for updates. Each file supports up to 500 comments of up to 1,000 characters each.

Under **Notifications**, choose whether to receive invitations, comments or mentions. A mention takes priority over a general comment notification. These options control new activity. The inbox keeps up to 100 entries. Mark individual entries or all displayed entries as read. Losing access prevents opening the file. Older notification titles can still appear in the inbox.

**Optional email delivery** is off by default. To enable it on the server, configure `SMTP_ADDR` (host and port, usually 587), `SMTP_FROM`, `SMTP_USER` and `SMTP_PASSWORD` in the private Compose environment and recreate the backend. The server requires STARTTLS. A recipient must link a verified Google account and opt in to email notifications. Email notices omit filenames and comment text. Delivery is best-effort, with up to four simultaneous sends and no retry queue. No mail credentials are included.

## Privacy, storage and accessibility

- **Privacy & Sharing** sets the suggested invitation role and the expiration for new viewer and editor links. A new file stays private. Choose no expiration, one day, seven days or thirty days. The owner can override the expiration before publishing. Copy or revoke active links in Settings. To change an existing expiration, revoke the link and create a new one.
- **Storage** totals the saved editor snapshots and uploaded file bytes, including trash. It excludes metadata, comments and files owned by others. Private uploads are stored as downloads of up to 5 MB each. They do not convert into editable files. Close all open editors for a file before moving it to trash. This revokes invitations and both types of link. **Restore** returns the file to its owner privately. **Delete forever** requires confirmation in Trash. There is no automatic deletion or account quota. Set infrastructure limits and monitor disk usage before a public deployment.
- **Accessibility** shares higher contrast and reduced motion settings with Appearance. Quick shortcuts toggle workspace search with `/`, document focus mode with Alt + Shift + F, and the outline with Alt + Shift + O. Standard editing shortcuts remain available.
- **Help & About** shows the user guide, application package version, source repository and a feedback link. Opening the link does not submit a report.

[Phone storage view](docs/storage-mobile.png)

## Create and share

| Choose | What you can do | Download |
| --- | --- | --- |
| Blank document or a template | Write with headings, lists, images, tables, an outline and live cursors. | PDF with selectable text, or use the print dialog. |
| New presentation | Add, duplicate or delete slides. Choose a palette per slide, edit the title and body and select **Present**. Use the arrow keys to navigate and Escape to return. | PowerPoint (.pptx) with editable titles and body text. |
| New spreadsheet | Edit A1–Z100, paste tab-separated ranges and apply bold or a fill. Enter a formula in a cell or the formula bar. Use Enter, Tab or the arrow keys to move between cells. | Excel (.xlsx) with numbers, text, supported formulas and cell styles. |

The download button in each editor creates the file in your browser. The moon or sun switches between light and dark modes. Use search and the file type filters to find previous work.

- **File name** appears in the top bar, browser tab, workspace and download name. Click the name or pencil to rename a document, presentation or spreadsheet. A blank name displays as **Untitled document**, **Untitled presentation** or **Untitled spreadsheet**.
- **Document heading** belongs to the page. Press Enter from the top bar to edit the heading, then Enter again to start writing. Changes to the heading appear in the outline and PDF. Older documents start with their previous title in both places. You can edit either one independently.
- **Insert image** sits beside the paperclip. Click in the document, a column or a table cell. Choose a PNG, JPG or JPEG with the image button, paste an image with Ctrl+V or Cmd+V, or drop a file onto the page. Insert one image at a time. Copy the actual picture or file. Pasting a web address inserts text. Your browser may convert clipboard images to PNG.
- **Image formatting** appears when you click or tap a picture. Drag a corner or use the width slider to resize it. Width ranges from 10% to 100% of the enclosing cell, column or page, with an upper limit of 75% when wrapping text. Choose left, centre or right. **Wrap text** flows the following text beside a left or right picture. **Image details** lets you add a visible caption and alternative text for screen readers. Press Escape or choose Done to return to writing.
- **Attachments** contains the original files. Everyone with document access can download them. To reuse a picture, choose **Insert into document** next to its filename. Older attachments may require uploading again. Removing a picture from the page keeps the file. To delete the file, remove all copies from the page and the letterhead, wait for **Saved**, then remove it from **Attachments**.
- **Image limits** apply to PNG and JPEG files up to 5 MB, 16 megapixels and 8,192 pixels on either side. Each document can hold 20 files totalling 8 MB and up to 60 image placements. Reusing a picture does not upload a second copy.
- **Printing images** includes the images on the page and their captions. In PDF output, wrapping places the following paragraph alongside the image when space permits. Later paragraphs and long captions may flow differently from the screen.
- **Layout** opens beside Insert image. Start with two or three independent columns, a left or right sidebar or a callout. Select paragraphs before inserting a layout to distribute them across the columns. Click in a pane and use **One column** to remove the layout and keep its contents. On narrow phone screens columns stack for reading. PDF output preserves the original columns.
- **Breaks** separate sections on a new page or use a divider on the same page. A page break starts a fresh sheet in the PDF. Place the cursor in a paragraph before inserting the break. Select the small close button on a marker to remove it.
- **Cover page** offers accent and classic designs. Enter a title, subtitle and byline, or leave the cover title blank to use the document heading. Select **No cover** to remove it.
- **Header & footer** sets the text and page numbers on every body sheet. **Letterhead** adds your name or organisation, contact details and an optional logo from the paperclip. Use **Apply changes** to save these settings with the document. The editable view is continuous. Use **PDF** or **Ctrl+P** to see the final pagination.
- **Text colour** works on the document heading, section headings and body text. Select words or choose a colour before typing. Place the cursor in a heading to colour it as a whole. Open the underlined **T** to choose a preset, use the colour picker or enter a six-digit hex value and select **Apply**. **Automatic** restores the default. Use the arrow keys to move between swatches and Escape to close the palette.
- **Eyedropper** samples the screen when supported on HTTPS or localhost. Other browsers let you tap another piece of text on the page to copy its colour.
- **Alignment** cycles left → right → centre → justify → left. Click in a heading or paragraph first. The icon shows the current alignment and its tooltip names the next one. Colour and alignment are shared with collaborators and included in the PDF. In Neutral, document pages and unfilled cells follow light or dark mode. Other themes keep them white. Printed pages and PDFs always use white paper. Dark inks can appear lighter on dark screens, while the original colours are preserved in the file.
- Spreadsheet formulas support references, parentheses, basic arithmetic and the functions SUM, AVERAGE, MIN, MAX and COUNT on a single rectangular range. Try `=B2*C2` or `=SUM(D2:D12)`. The parser never evaluates JavaScript. Unsupported expressions are saved as text in Excel.
- **Private collaboration** is the default. Choose **Share**, invite a SyncSpace username as an editor or viewer, then send them the private link. The URL alone does not grant access.
- **Viewer link.** As the owner, open **Share**, choose **Create link** beside **Viewer link** and copy it. Anyone holding this address can read and download the saved version without signing in. Reload for changes.
- **Editor link.** Select **Create link** beside **Editor link** and copy it. Anyone with this link and a SyncSpace account can edit the file in real time. People can sign in or register from the link. They need to keep the link to reopen the file. Use a direct invitation instead if you only want one named person to edit or see private comments.
- **Revoke or expire links.** Use **Share** or **Privacy & Sharing**. Revoking an editor link disconnects its sessions. The other link and direct invitations keep working. Revocation cannot retract copies already read or downloaded. Keep both URLs private, including the text following the hash. Only send the editor link to people you trust.
- **Clean PDF and print.** In a document use **PDF** to download or **Ctrl+P** (Mac **Cmd+P**) or the print button for a printable PDF. Allow the new tab or use the downloaded file if pop-ups are blocked. If printing does not open automatically, select the printer in the PDF viewer. The page heading appears once. A blank heading stays blank. Margins are 20 mm on A4, Letter and Legal, and 15 mm on A5. The browser's own **Print webpage** command can include the current URL, including share links. Turn off **Headers and footers** before sharing a browser printout.
- Links use your current browser origin. A localhost link works only on that computer. Use a properly secured, reachable deployment for people on other devices.

## Run locally

Install Docker with Compose v2 and BuildKit. For Google sign-in, follow the [OAuth setup guide](docs/GOOGLE.md) first. Password accounts work with no OAuth configuration. In a terminal at the project root, run

```sh
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000) once the services start. Only the frontend port is published, on the loopback interface. MongoDB uses a named volume. Run `docker compose down` to stop the services and retain the data.

1. Select **New here? Create an account**. Use a 3–32 character username beginning with a letter or digit, followed by letters, digits, underscores or hyphens. Passwords must be 8–72 bytes.
2. Open a second browser profile or private window at the **same address** and register a different username.
3. In the first window, create a blank document or use one of five editable templates. Select **Share**, enter the other username and choose **Can edit** or **Can view**. Select **Invite**. This grants access inside SyncSpace without sending an email.
4. Copy the link to the second window or refresh its document library. A private URL alone grants no permission. To revoke access, select **Remove** beside the username.
5. Type on the same line in both windows. Try taking one tab offline in browser developer tools, typing a paragraph and reconnecting. Wait for **Saved** before closing. Use the SyncSpace logo to return to the library.

A file can only be opened for the first time with an active connection. While it is open, the editor works through temporary outages. If you close the page with pending edits, reopen the same document with the same account, browser profile and origin after reconnecting. Clearing browser data or closing the last private window can erase unsent work.

## Run without Docker

Use Node.js 22.12 or newer, Go 1.22.3 or newer, and MongoDB. Start MongoDB on 127.0.0.1 port 27017 or set `MONGO_URI` in the backend terminal. Never put database credentials in frontend code.

In one terminal from the project root, run

```sh
cd backend
npm ci
go run .
```

The Go server starts the Yjs worker itself. Keep Node on PATH and run from the backend directory. If you use VS Code, open that folder as the Go module. `go run .` includes all the Go files.

In another terminal from the project root, run

```sh
cd frontend
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies HTTP and WebSocket requests under `/api` to the Go server. To use an alternate API port, set `PORT` on the backend and `BACKEND_URL` on the frontend, for example `http://127.0.0.1:8090`. If changing the browser origin, include its exact scheme, host and port in `APP_ORIGINS`.

## Architecture

```mermaid
flowchart LR
  A[Browser A · Editors + Yjs] <-->|local pending updates| Q[(IndexedDB A)]
  A <-->|HTTP + WebSocket| G[Go · session and role checks]
  B[Browser B · Editors + Yjs] <-->|HTTP + WebSocket| G
  B <-->|local pending updates| P[(IndexedDB B)]
  G <-->|optional OAuth| I[Google]
  V[View link holder] -->|read-only snapshot| G
  G <--> R[Per-file room]
  R <-->|snapshot + deltas over stdio| W[Node · Yjs merge and validation]
  R <-->|conditional snapshot write| M[(MongoDB)]
  G <-->|accounts and permissions| M
```

### Trace a keystroke

1. **Local edit.** Lexical renders immediately. Its collaboration plugin turns the edit into a Yjs operation. Each inserted item has a writer ID and logical clock. The document heading is a separate Y.Text in the same document.
2. **Queue.** [RoomProvider](frontend/src/components/RoomProvider.ts) records the binary update in IndexedDB, scoped to the account and document. It merges pending updates after 65 ms and allows one unacknowledged batch per connection.
3. **Transport.** [Go](backend/rooms.go) verifies the session and document role at the handshake, then checks live membership and edit permission on incoming messages. It groups edits for 180 ms from the first pending batch. A slow peer with a full send queue is disconnected.
4. **Validation and storage.** The [Yjs worker](backend/crdt.mjs) reconstructs the committed state, applies each candidate separately and checks the resulting Lexical tree. Unsupported changes do not contaminate the rest of the batch. Go conditionally writes the new snapshot, title, timestamp and incremented revision in one MongoDB document.
5. **Replication.** After MongoDB acknowledges the write, Go broadcasts the merged delta and confirms each accepted batch. Other clients apply it to their own Y.Doc. The sender removes the acknowledged entries from IndexedDB. Replaying identical Yjs updates is idempotent.
6. **Recovery.** The server sends pings every 15 seconds and allows 45 seconds for a pong. Reconnect uses exponential backoff with jitter. The client merges a fresh authorized snapshot into its local state and retries unconfirmed updates. A restart requires signing in again.

Room updates share a mutex with access changes, so revocation and commit have an order. Cursor offsets are ephemeral, user names are set by the server and cursor traffic never writes to MongoDB.

## Run the checks

Use a disposable local database. The integration suite creates random test users and documents and leaves them in that database. It requires the running application and uses port 3000 by default.

```sh
cd backend
npm ci
npm test
go test -race ./...
go vet ./...
cd ../frontend
npm ci
npm run lint
npm run build
cd ../loadtest
npm ci
npx playwright install chromium
npm test
```

The Go race detector needs a supported platform and C compiler. Set `CHROMIUM_PATH` to an existing Chromium executable to skip downloading another. For Vite development, set `BASE_URL=http://127.0.0.1:5173` before starting the integration suite. Use the URL without a trailing slash. [Test cases and evidence](docs/EVALUATION.md) explain what each check proves.

## Storage and upgrades

The default database is `syncspace`. Set `MONGO_DB` to override it. The `accounts` collection contains normalized usernames, private profiles, versioned appearance and editor preferences, optional bcrypt password hashes and linked Google account identifiers. The `crdt_documents` collection contains one versioned snapshot per document, its owner, user roles and list metadata. The file list excludes snapshots, access lists and link tokens. A file has a fixed kind. Earlier private files with no kind open as documents. Presentations use a Y.Array of slides with shared Y.Text fields. Spreadsheets use sparse Y.Maps for cell contents and styles. Each file type has a separate server-side validation schema. Presentations and spreadsheets store the file title in a Y.Text. Documents keep that Y.Text for the page heading and its formatting in `titleFormat`. Their file name is stored separately in the `file` map. Older snapshots fall back to their original title until the first rename or heading edit. Deploy the Go service and its Node worker before the frontend. Hard-refresh open editor tabs before renaming documents or adding images. Older clients cannot display the new images and layout blocks. No database migration or new secrets are needed for image insertion.

**Upgrade note.** This version replaces the old public snapshot endpoints and WebSocket protocol. Use the matching frontend and backend together. Earlier documents in `google_docs.documents` or `syncspace.documents` have no verified owners. They are left untouched and do not appear in the new library. Back up existing data and establish ownership separately before migrating. For a small set of old documents, copy the text from a trusted local copy of the old app into private documents and reapply formatting. Do not expose the old public service alongside the new one.

## Limitations and next steps

- **File formats.** This is an editor with exports. Office file import, multiple workbook tabs, slide images and arbitrary PowerPoint layouts are outside this version. Presentations have up to 100 slides, 160 title characters and 2,000 body characters per slide. Keep slide text short to fit on screen. A sheet has 26 columns and 100 rows with up to 2,048 characters per cell. Simultaneous writes to the same cell resolve to one Yjs map value. Different cells merge independently. PDF uses an embedded font and may differ from the browser for special scripts, fonts and layout. Try Print for those documents.
- **One server instance.** Sessions and active rooms live in memory. A shared session store, per-room ownership, cross-node fan-out and access invalidation would be needed for multiple replicas. The MongoDB revision check alone does not provide distributed coordination.
- **Cost and latency.** Each accepted batch rewrites one snapshot. Validation reconstructs state per candidate, and one worker serializes work across rooms. Full snapshots on reconnect simplify recovery but cost bandwidth. For larger documents, use worker partitions and an update log with periodic checkpoints and state-vector catch-up.
- **Editing semantics.** Concurrent insertions can appear in either deterministic Yjs order. Deleting a block while someone edits it can hide their work. There is no version history or general undo of someone else’s deletion. Cursor offsets are approximate during concurrent changes.
- **Limits.** Up to 32 live sockets per room, 512 KiB per submitted update and 4 MiB per stored Yjs snapshot. Unsupported or oversized edits pause sync. Copy unsent text before choosing **Reset local edits**. Pasting supports plain text and image files. HTML formatting and remote image links are ignored.
- **Privacy.** Removing access prevents future server reads and writes. It cannot retract copies someone already received. Pending edits in IndexedDB are local data, accessible to someone controlling that browser profile. Use separate profiles on shared devices.
- **Deployment.** This is a local evaluation build. Use a same-origin proxy supporting WebSocket upgrades, HTTPS/WSS, `SECURE_COOKIE=true`, exact `APP_ORIGINS`, database authentication, rate limits, monitoring and backups before public use. In-memory sessions last 24 hours or until logout or restart. No email verification, password recovery or production security audit is included. The old standalone static deployment needs a same-origin API proxy.
