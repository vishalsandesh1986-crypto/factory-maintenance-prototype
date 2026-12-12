# App ko live karna: Cloudflare free (koi card nahi chahiye)

App ka code GitHub repo **factory-maintenance-prototype** ki branch **`real-app`** mein hai.
Purana prototype `main` branch par waise hi hai.

Sab kuch Cloudflare ke **free plan** par chalega: website (Pages), data (D1 database), photos (D1 mein, chhoti karke).
Login har bande ka apna: username + 6 digit PIN. PIN server par hash karke rakha jaata hai.

## Aapko sirf ye 4 kaam karne hain (dash.cloudflare.com, laptop/computer se aasaan)

**1. Database banao**
- Left menu: **Storage & Databases → D1 SQL Database → Create**
- Name: `factory-db` → **Create**

**2. Website banao (GitHub se)**
- Left menu: **Workers & Pages → Create**
- **Pages** wala option chuno (agar sirf Workers dikhe to neeche "Looking to deploy Pages? Get started" dabao)
- **Import an existing Git repository** → GitHub connect/allow karo → repo **factory-maintenance-prototype** chuno → **Begin setup**
- Production branch: **`real-app`**
- Framework preset: **None**, Build command: **khaali chhodo**, Build output directory: **`site`**
- **Save and Deploy**

**3. Database ko website se jodo**
- Naye Pages project mein: **Settings → Bindings → Add → D1 database**
- Variable name: **`DB`** (bilkul aise, capital), Database: **factory-db** → **Save**
- Fir **Deployments** tab → sabse upar wali deployment ke "..." → **Retry deployment**

**4. Owner login banao (turant)**
- `xxxx.pages.dev` link kholo. Pehli baar "Create owner login" wala form khulega.
- Naam, factory ka naam, username (jaise `pankaj`) aur 6 digit PIN daalo.
- **Jo pehle banata hai wahi owner banta hai**, isliye link milte hi ye kaam kar lo.

Baaki sab app ke andar: **Staff tab → People** mein har worker/store manager ko login (username + PIN) do.
Phone par link khol kar "Add to Home Screen" karo, app jaisa khulega.

## Free plan ki limit (is factory ke liye kaafi)
- Requests: 1 lakh/din. Database: 5 GB, 1 lakh likhai/din, 50 lakh padhai/din.
- Ek photo lagbhag 150-300 KB, yaani hazaron photo aaram se.

## Agar kuch gadbad ho
- App mein "Setup is not finished: database not connected" dikhe → Step 3 dobara karo (naam `DB` hona chahiye) aur Retry deployment.
- PIN bhool gaye → owner **Staff → People** mein naya PIN de sakta hai. Owner khud bhool jaye → mujhe batao.
- 5 baar galat PIN → us username par 15 minute ka lock.

## Developer notes
- `node build.mjs` → `dist/` aur `site/` banata hai (site/ commit hota hai, Cloudflare par build nahi chalta).
- Server: `functions/api/[[path]].js` → `server/api.js` (wahi rules `src/reducer.js` se). Tables pehli request par khud bante hain.
- Tests: `npm test` (unit + server), `node tests/e2e/run.mjs` (demo), `node tests/e2e/live.mjs` (Cloudflare jaisa, local SQLite).
- `supabase/` folder purana option hai (Supabase), abhi use nahi ho raha.
