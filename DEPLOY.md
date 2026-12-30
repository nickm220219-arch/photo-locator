# Deploying International Photo Locator to the Cloud

This app is fully pre-configured and hardened for multi-user public cloud hosting (`0.0.0.0` binding, per-IP rate limiting to protect your Gemini quota, SSRF protection, in-memory processing with zero disk storage, and optional `APP_ACCESS_CODE` password protection).

> **Important:** Your local `.env` file is listed in `.gitignore` and `.dockerignore` so your personal API key is **never** uploaded to GitHub or baked into a Docker image. Always paste `GEMINI_API_KEY` into your cloud provider's **Environment Variables / Secrets** panel.

---

## Option 1: Free 24/7 Cloud Hosting on Render.com (Recommended, No Credit Card Needed)

A `render.yaml` Blueprint is already included in this folder.

1. Push this `photo-locator` folder to a new GitHub repository:
   ```powershell
   cd C:\Users\Nmehr\.gemini\antigravity\scratch\photo-locator
   git add .
   git commit -m "Cloud-ready International Photo Locator"
   git branch -M main
   git remote add origin https://github.com/<YOUR_USERNAME>/photo-locator.git
   git push -u origin main
   ```
2. Sign in to **https://dashboard.render.com** → click **New +** → **Blueprint** (or **Web Service**) and select your `photo-locator` repo.
3. When prompted for **`GEMINI_API_KEY`**, paste your Gemini API key.
4. Click **Deploy** — Render gives you a public `https://international-photo-locator-xxxx.onrender.com` URL that anyone in the world can open!

---

## Option 2: 1-Click Cloud Hosting on Railway or Vercel

- **Railway (`railway.json` + `Dockerfile` included):**
  1. Push to GitHub (or use the **Railway** plugin in Antigravity).
  2. Create a new project on **https://railway.com** from your repo.
  3. Add `GEMINI_API_KEY` under **Variables** and click **Generate Domain**.

- **Vercel (`vercel.json` + `api/index.js` included):**
  1. Import the GitHub repo at **https://vercel.com/new**.
  2. Add `GEMINI_API_KEY` and `GEMINI_VISION_MODEL=gemini-3-flash-preview` under **Environment Variables** and click **Deploy**.
  *(Note: Vercel Hobby serverless functions cap request bodies at 4.5 MB; for large 25–35 MB raw photos or videos, prefer Render, Railway, or Fly.io.)*

---

## Option 3: Instant Public Link From Your Own PC (30 Seconds, Zero Account Needed)

If you just want friends to use the server running on your PC right now with a temporary public `https://....trycloudflare.com` link:

```powershell
winget install Cloudflare.cloudflared
cloudflared tunnel --url http://127.0.0.1:3456
```

Copy the `https://....trycloudflare.com` URL printed in the terminal and share it with anyone!

---

## Built-In Cloud Protections

- **Quota Protection (`SCAN_RATE_LIMIT_MAX=25`):** Limits each visitor IP to 25 scans per 15 minutes using your server's Gemini key. Visitors who paste their own API key in **AI Vision: Setup** bypass the limit automatically.
- **Optional Password Gate (`APP_ACCESS_CODE`):** Set `APP_ACCESS_CODE=my-secret-code` in your cloud environment variables if you only want invited friends to use your server.
- **Zero Photo Storage:** Uploaded photos and video frames are processed strictly in RAM (`multer.memoryStorage()`) and discarded immediately after each request.
