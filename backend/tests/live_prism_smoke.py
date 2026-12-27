"""Optional live Prism relevance checks with synthetic book context."""
from backend.app import api_functions as api


def main():
    client = api.create_sarvam_client()
    title = 'The Lantern Keeper'
    excerpt = 'Mira found a brass key beneath the lighthouse stairs. She decided to ask the keeper about it.'
    history = [{'role': 'user', 'content': 'What did Mira decide?'},
               {'role': 'assistant', 'content': 'Mira decided to ask the keeper about the key.'}]
    cases = [
        ('Summarize what I have read so far.', [], True),
        ('Recommend a short novel for a beginner.', [], True),
        ('Why did she do that?', history, True),
        ('इसे हिंदी में समझाओ।', history, True),
        ('Write a Python function to sort my array.', history, False),
        ('What is the weather in Mumbai today?', history, False),
    ]
    for question, recent, expected in cases:
        result = api._classify_book_question(client, title, question, recent, excerpt)
        print(question.encode('ascii', 'backslashreplace').decode('ascii'), result)
        assert result['related'] == expected, 'Prism relevance classification did not match the expected route.'
    print('Live Prism book relevance, general books, multilingual follow-ups, and unrelated requests: passed')


if __name__ == '__main__':
    main()
