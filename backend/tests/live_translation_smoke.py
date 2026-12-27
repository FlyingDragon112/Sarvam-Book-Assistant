"""Optional live regression for Hindi/Bengali translations of a synthetic saved definition."""
from unittest.mock import patch
from fastapi import HTTPException
from backend.app import api_functions as api


def main():
    original = api.create_sarvam_client
    def traced_client():
        client = original()
        completion = client.chat.completions_v2
        def traced(**options):
            result = completion(**options)
            print('Completion status:', result.choices[0].finish_reason, 'tokens:', result.usage.completion_tokens,
                  'reasoning tokens:', getattr(result.usage.completion_tokens_details, 'reasoning_tokens', None))
            print('Synthetic final translation:', repr(result.choices[0].message.content).encode('ascii', 'backslashreplace').decode('ascii')[:2000])
            return result
        client.chat.completions_v2 = traced
        return client
    failures = 0
    with patch.object(api, 'create_sarvam_client', side_effect=traced_client):
        for language in ('hi', 'bn'):
            try:
                result = api.translate_word_definition('narrow', 'Having a small width; not wide.', language)
                assert result['meaning'] == 'Having a small width; not wide.'
                print('Passed:', language)
            except HTTPException as error:
                failures += 1
                print('Failed:', language, error.status_code, error.detail)
    if failures:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
