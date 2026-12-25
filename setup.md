if env not activated:
  .env\Scripts\Activate
cd backend 
python -m uvicorn backend.app:app --reload

cd frontend
npm run dev

# test@example.com
# test123456