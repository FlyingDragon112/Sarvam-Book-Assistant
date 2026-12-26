"""Optional live LLM smoke test with synthetic book content and no stored user data."""
from unittest.mock import patch
from uuid import UUID
from backend.app import api_functions as api


def main():
    text = 'Mira found a brass key beneath the lighthouse stairs. She decided to ask the keeper about it.'
    book = {'title': 'Synthetic Lighthouse Story', 'total_pdf_pages': 170, 'last_text_anchor': {}}
    rows = [{'page_num_pdf': 1, 'page_content': {'blocks': [
        {'block_id': 'p1-b1', 'text': text + ' UNREAD: The key opens a secret vault.'}]}}]
    with patch.object(api, 'get_book', return_value=book), patch.object(api, '_db_request', return_value=rows):
        result = api.book_chat(api.DatabaseUser('synthetic-reader', 'not-used'), UUID(int=1), api.BookChatRequest(
            question='Summarize what I have read so far in two short sentences.',
            read_until={'source_page': 1, 'block_id': 'p1-b1', 'offset': len(text)}))
    print(result['answer'].encode('ascii', 'backslashreplace').decode('ascii'))
    assert result['answer'].strip()
    assert 'secret vault' not in result['answer'].lower()
    print('Live Sarvam 105B chatbot response with read-only synthetic context: passed')


if __name__ == '__main__':
    main()
