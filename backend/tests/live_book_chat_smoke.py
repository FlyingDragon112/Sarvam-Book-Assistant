"""Optional live LLM smoke test with synthetic book content and no stored user data."""
from unittest.mock import patch
from uuid import UUID
from backend.app import api_functions as api


def main():
    original_client = api.create_sarvam_client
    def traced_client():
        client = original_client()
        completion = client.chat.completions_v2
        def traced(**options):
            result = completion(**options)
            content = result.choices[0].message.content
            print('Synthetic final content:', repr(content).encode('ascii', 'backslashreplace').decode('ascii')[:1800])
            return result
        client.chat.completions_v2 = traced
        return client
    text = 'Mira found a brass key beneath the lighthouse stairs. She decided to ask the keeper about it.'
    book = {'title': 'Synthetic Lighthouse Story', 'total_pdf_pages': 170, 'last_text_anchor': {}}
    rows = [{'page_num_pdf': 1, 'page_content': {'blocks': [
        {'block_id': 'p1-b1', 'text': text + ' UNREAD: The key opens a secret vault.'}]}}]
    questions = [
        "Summarize what I've read so far",
        'Explain the current passage',
        'Quiz me with exactly three numbered questions about plot events I have read so far. Give only the questions and wait for my answers before revealing yours.',
        'Tell me all the characters introduced till now. Give a short description of each from the text I have read so far, without mentioning later events.',
    ]
    with patch.object(api, 'get_book', return_value=book), patch.object(api, '_db_request', return_value=rows), \
         patch.object(api, 'create_sarvam_client', side_effect=traced_client):
        for question in questions:
            result = api.book_chat(api.DatabaseUser('synthetic-reader', 'not-used'), UUID(int=1), api.BookChatRequest(
                question=question,
                read_until={'source_page': 1, 'block_id': 'p1-b1', 'offset': len(text)}))
            assert result['answer'].strip()
            assert any(character.isalnum() for character in result['answer'])
            assert 'secret vault' not in result['answer'].lower()
            if question.startswith('Summarize'):
                assert any(term in result['answer'].lower() for term in ('mira', 'key', 'keeper', 'lighthouse'))
            print('Quick action passed:', question[:55])
    print('Live Sarvam 105B chatbot response with read-only synthetic context: passed')


if __name__ == '__main__':
    main()
