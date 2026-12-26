# Deploy on Render

The project uses the same deployment pattern as the Go game: one backend server
serves both the built React frontend and the API on one public URL.

1. Push the repository, including render.yaml, to GitHub.
2. In Render choose New → Blueprint and connect the repository.
3. Enter SUPABASE_PUBLISHABLE_KEY and SARVAM_API_KEY when prompted and deploy.
4. Open the single pageling service URL.
5. Set that URL as the Site URL in Supabase Auth URL Configuration.

No FRONTEND_ORIGINS, separate frontend service, or API-host setup is needed.
The build installs frontend dependencies, builds React, and installs Python
requirements. FastAPI serves frontend/dist and exposes /api/auth/login,
/api/auth/me, /api/onboarding, and /api/health. API documentation is at /docs.

For local development run FastAPI and Vite separately; Vite proxies /api to
FastAPI. Alternatively build the frontend and start Python to serve everything
on http://localhost:8000.

Signed-in users' PDFs are stored in the private Supabase `books` bucket, with
metadata in `books`, extracted pages in `loaded_pages`, and reading positions
in the book record. Notes and highlights also persist. The bucket's owner access
policies must already be configured. No local disk persistence is required for
the website's PDF flow. Development preview still uses the in-memory demo book.

For an existing Render service, add `SARVAM_API_KEY` manually in Environment and
redeploy. New Blueprint `sync: false` settings are prompted only on first setup.
If creating a Web Service manually, use `pip install -r requirements.txt` as part
of the existing combined build command; this installs multipart upload support.

If you already created the old pageling-api and pageling-web services, this
Blueprint uses a new service named pageling. After checking the new deployment,
remove the old services yourself if you no longer need them.
