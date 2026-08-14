Security additions

- Added Helmet for secure HTTP headers
- Added HPP to protect against HTTP parameter pollution
- Added xss-clean to sanitize user input
- Added express-rate-limit to limit abusive requests
- Added express-validator and request validation middleware
- Added a placeholder Arject adapter at `src/services/arjectAdapter.js` for IP/reputation/bot checks

Setup

1. Install new dependencies:

```bash
cd Qatalyst-Backend
npm install
```

2. Start the server in development:

```bash
npm run dev
```

Notes

- The Arject adapter is a placeholder — replace with the real SDK integration and API keys.
 - To integrate Arcjet (Arcjet docs: https://docs.arcjet.com/get-started), install the official packages
	 and set `ARCJET_KEY` in your environment. Example (adjust package names if your Arcjet plan
	 requires different packages):

```bash
npm install @arcjet/inspect @arcjet/ip
```

Create a local env file `.env.local` with:

```env
ARCJET_ENV=development
ARCJET_KEY=ajkey_yourkey
```

Then start the app with the env file (example):

```bash
node --env-file .env.local src/index.js
```
- Webhook endpoints that require raw body (like Flutterwave) are left as-is and are invoked before body parsers.
- Adjust `express-rate-limit` settings for your production traffic patterns.
