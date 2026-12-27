"""Optional live check using a synthetic sentence; uses a small amount of credits."""
import os
from fastapi import HTTPException
from backend.app import api_functions
from sarvamai.core.api_error import ApiError


def main():
    original = api_functions.create_sarvam_client
    def traced_client(*args, **kwargs):
        client = original(*args, **kwargs)
        completion = client.chat.completions_v2
        def traced(**options):
            try:
                result = completion(**options)
            except ApiError as error:
                safe = str(error.body).replace(os.environ.get('SARVAM_API_KEY', ''), '[redacted]')
                print('Upstream status:', error.status_code, 'details:', safe[:1500])
                raise
            print('Finish reason:', result.choices[0].finish_reason)
            print('Synthetic final response:', repr(result.choices[0].message.content).encode('ascii', 'backslashreplace').decode('ascii')[:2000])
            return result
        client.chat.completions_v2 = traced
        return client
    api_functions.create_sarvam_client = traced_client
    try:
        result = api_functions.lookup_word_meaning(api_functions.WordMeaningRequest(
            word='bank', context='She sat on the bank of the river.'))
        assert result['translations'] == {}
        translated = api_functions.translate_word_definition(result['word'], result['meaning'], 'hi')
        assert translated['meaning'] == result['meaning']
        assert translated['translations']['hi']['term']
        assert any('\u0900' <= character <= '\u097f' for character in translated['translations']['hi']['explanation'])
        print('English default and Hindi definition translation passed.')
        print('Live word meaning passed:', result['word'])
    except HTTPException as error:
        print('Application response:', error.status_code, error.detail)
        raise SystemExit(1) from None
    finally:
        api_functions.create_sarvam_client = original


if __name__ == '__main__':
    main()
