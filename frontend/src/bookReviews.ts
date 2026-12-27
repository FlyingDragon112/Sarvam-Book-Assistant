import { apiRequest } from './apiClient'

export type BookReviewDraft = { rating: number | null; author: string | null; content: string }
export type BookReview = BookReviewDraft & { id: string; book_id: string; book_title: string; created_at: string }

export async function loadBookReviews(token: string, signal?: AbortSignal): Promise<BookReview[]> {
  const reviews: BookReview[] = []
  for (let offset = 0; ; offset += 100) {
    const batch = await apiRequest<BookReview[]>(`/reviews?limit=100&offset=${offset}`, token, { signal })
    reviews.push(...batch)
    if (batch.length < 100) return reviews
  }
}

export function saveBookReview(bookId: string, token: string, review: BookReviewDraft) {
  return apiRequest<BookReview>(`/books/${bookId}/review`, token, { method: 'PUT', body: JSON.stringify(review) })
}
