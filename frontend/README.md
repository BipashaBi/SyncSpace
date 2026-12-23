# SyncSpace frontend

See the [project setup](../README.md) for the matching Go server, MongoDB and Yjs worker. Run `npm ci` followed by `npm run dev`. The browser connects to the same origin under `/api`. Use `BACKEND_URL` to change the Vite proxy destination. The default destination is `http://127.0.0.1:8080`.

- [RoomProvider](src/components/RoomProvider.ts) integrates the Lexical collaboration plugin with the authenticated WebSocket, IndexedDB outbox and save indicators.
- [Editor](src/components/Editor.tsx) hosts the document and outline. [Toolbar](src/components/Toolbar.tsx) handles formatting. [EditorNavbar](src/components/EditorNavbar.tsx) manages invitations.
- [Office](src/components/Office.tsx) hosts the presentation and spreadsheet editors. [Grid calculations](src/grid.ts) parse a restricted set of formulas. [Downloads](src/export.ts) generate PDF, PowerPoint and Excel files locally.
- [Google sign-in](../docs/GOOGLE.md) is configured entirely on the backend.
- [Browser tests](../loadtest/browser.mjs) use separate accounts and browser contexts.

Run `npm run lint` and `npm run build` before shipping. Serve the resulting assets with a reverse proxy that handles both HTTP and WebSocket requests, as shown in [nginx.conf](nginx.conf).
