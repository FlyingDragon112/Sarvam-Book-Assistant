# Deploy frontend and backend together on Vercel

This repository deploys as **one Vercel project and one website URL**. Vercel loads the FastAPI app through root `app.py`. The build script compiles React with `/api` as its API URL; FastAPI serves `frontend/dist`, and Vercel can promote those public assets to its CDN. No second backend URL or frontend-origin setting is needed.

## Deploy

1. Commit and push these changes to GitHub.
2. In Vercel, select **Add New → Project** and import this repository.
3. Set **Root Directory** to the repository root (`.`), **not** `frontend` or `backend`.
4. Select the **FastAPI** framework preset. Keep the configured build command (`node scripts/vercel-build.mjs`) and leave Output Directory unset. Do not use the Vite preset for this combined deployment.
   In Build settings, use Node.js **24.x** for the frontend build. Python **3.12** is selected by `.python-version`.
5. Add these environment variables for Production and any Preview deployments you want to test:

   | Name | Value |
   | --- | --- |
   | `SUPABASE_URL` | Your Supabase project URL, without `/rest/v1/` |
   | `SUPABASE_PUBLISHABLE_KEY` | Your existing Supabase publishable key (the anon key also works under `SUPABASE_ANON_KEY`) |
   | `SARVAM_API_KEY` | Your existing Sarvam subscription key |

   `COOKIE_SECURE=true` is already configured in `vercel.json`. Keep secrets in Vercel's environment settings; do not upload `backend/.env`. You do not need `PORT`, `API_PROXY_TARGET`, a separate backend URL, or a `VITE_` secret.

6. Enable **Fluid compute** if it is not already enabled. The function is configured for a maximum request duration of 300 seconds, within the current Hobby limit with Fluid compute.
7. Click **Deploy**.

After deployment, check:

- `/` displays Pageling.
- `/api/health` returns `{"status":"ok"}`.
- Signing in and refreshing keeps the session.
- Uploading a PDF opens the reader, including a PDF larger than 4 MiB.
- Starting a sample book still works.

## PDF storage

Keep the existing private Supabase `books` bucket and its owner-scoped insert/read/delete policies. No new tables or policies are required for this deployment.

PDFs up to 4 MiB use the existing multipart upload endpoint. Larger PDFs upload directly from the browser to Supabase Storage, bypassing Vercel's default 4.5 MB request-body limit. The backend issues a 15-minute, account-bound upload ticket, validates the uploaded PDF, and saves the book metadata. The app's 25 MiB PDF limit remains in effect. If a ticket expires during an upload, upload the file again; a file uploaded without successful completion may require later cleanup in Storage.

The storage upload uses the signed-in user's token and the public Supabase key; it does not use a service-role key. Ensure the bucket's own file-size limit allows up to 25 MiB and `application/pdf` uploads.

Optional: set `UPLOAD_SIGNING_KEY` to a separate server-side secret. Otherwise upload tickets are signed using the existing Sarvam key. Rotating that key invalidates unfinished upload tickets.

## Limits and updates

- Vercel runs FastAPI as a function, rather than a continuously running server. Parse jobs and cached pages remain in Supabase, so later requests can resume them.
- Very long model requests can still reach the function timeout. Retry the reader's load action to resume its saved Parse jobs.
- Redeploy after changing environment variables. Future pushes to the connected production branch deploy both parts together.
- Local development and the existing Render configuration continue to work.

References: [FastAPI on Vercel](https://vercel.com/docs/frameworks/backend/fastapi), [function limits](https://vercel.com/docs/functions/limitations).
