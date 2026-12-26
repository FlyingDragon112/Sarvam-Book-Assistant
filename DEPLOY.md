# Deploy both services on Render

1. Commit `render.yaml` and push the repository to GitHub.
2. In Render, select **New → Blueprint** and connect that repository.
3. Enter your Supabase publishable key when prompted. For `FRONTEND_ORIGINS`,
   enter your intended frontend HTTPS URL if known, or `http://localhost:5173`
   temporarily. Apply the Blueprint to create both services.
4. Once `pageling-web` is created, copy its actual public URL. In `pageling-api`
   **Environment**, set `FRONTEND_ORIGINS` to that URL without a trailing slash,
   then save and redeploy the backend. If you already entered the correct URL,
   no change is needed. This one-time step avoids circular service references.
5. Set the Supabase Auth Site URL to the frontend URL as well.

The frontend automatically gets the backend's public hostname through the
Blueprint and builds its API URL from it. Do not override it with `/api` on
Render; that prefix is for the local Vite proxy. The backend starts from the
repository root and uses Render's assigned `PORT`.

The API uses the free web service plan; the frontend is a static site. Supabase
stays external. Set future backend API keys such as `SARVAM_API_KEY` directly in
Render when needed. Never commit `backend/.env`.

The library currently keeps books in memory, so refreshing clears them. Render
also does not persist the Python parser's local cache on its free service.
