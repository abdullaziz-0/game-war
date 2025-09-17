
Questions War - Online prototype
=================================

What's included:
- Node.js + Express + Socket.io server (server.js)
- Public frontend pages: index.html (join), host.html, player.html
- data/questions.json and data/cards.json (sample data)
- local JSON DB fallback (data/db_local.json).

Run locally:
1. Install Node.js (version >=18)
2. unzip the project and open terminal in project folder
3. npm install
4. node server.js
5. Open http://localhost:3000 in your browser (host and players)

Using MongoDB Atlas (optional):
- Create a free MongoDB Atlas cluster and get a connection string.
- Set env MONGO_URI to that string, and optionally MONGO_DB_NAME.
- Start server with: MONGO_URI="..." node server.js

Deploying online (Render.com / Railway.app / Fly.io):
- Push repo to GitHub.
- Create a new service on Render or Railway, link the GitHub repo.
- Set environment variables (MONGO_URI, JWT_SECRET).
- Start command: node server.js
- These platforms support WebSockets; use MongoDB Atlas for production DB.

If you want, I can:
- Add full game logic (teams, cards activation, scoring)
- Add QR-code generation and nicer UI
- Prepare a GitHub repo and step-by-step Render deployment guide
