if env not activated:
  .env\Scripts\Activate
python -m uvicorn backend.app:app --reload

cd frontend
npm run dev

creds
# test@example.com
# test123456