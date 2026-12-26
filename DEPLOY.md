# Deploy on Render

The project uses the same deployment pattern as the Go game: one backend server
serves both the built React frontend and the API on one public URL.

1. Push the repository, including render.yaml, to GitHub.
2. In Render choose New → Blueprint and connect the repository.
3. Enter SUPABASE_PUBLISHABLE_KEY when prompted and deploy.
4. Open the single pageling service URL.
5. Set that URL as the Site URL in Supabase Auth URL Configuration.

No FRONTEND_ORIGINS, separate frontend service, or API-host setup is needed.
The build installs frontend dependencies, builds React, and installs Python
requirements. FastAPI serves frontend/dist and exposes /api/auth/login,
/api/auth/me, /api/onboarding, and /api/health. API documentation is at /docs.

For local development run FastAPI and Vite separately; Vite proxies /api to
FastAPI. Alternatively build the frontend and start Python to serve everything
on http://localhost:8000.

The library still holds books only in memory, and the Python parser's local
cache is not durable on Render's free plan. Supabase remains an external service.

If you already created the old pageling-api and pageling-web services, this
Blueprint uses a new service named pageling. After checking the new deployment,
remove the old services yourself if you no longer need them.
