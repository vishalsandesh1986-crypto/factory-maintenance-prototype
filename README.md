# Factory Maintenance App

Phone-first app for a factory: machines, breakdowns (with photos), tasks, store/parts, AMC, employee attendance,
QR code per machine, Excel export. English / Hindi / Gujarati. Works offline and syncs when internet is back.

- **Live setup (Cloudflare free: Pages + D1):** see [SETUP.md](SETUP.md).
- **Demo:** open `index.html` from a static server without a server config; sample data is kept on the phone only.

Roles: Partner (owner), Store manager, Worker. All permission rules live in `src/reducer.js` and are enforced
again on the server (`server/api.js`).
