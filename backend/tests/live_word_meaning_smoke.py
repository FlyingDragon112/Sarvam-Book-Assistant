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
            print('Synthetic response metadata:', result.model_dump_json()[:7000].encode('ascii', 'backslashreplace').decode('ascii'))
            return result
        client.chat.completions_v2 = traced
        return client
    api_functions.create_sarvam_client = traced_client
    try:
        result = api_functions.lookup_word_meaning(api_functions.WordMeaningRequest(
            word='bank', context='She sat on the bank of the river.', language='hi'))
        print('Live word meaning passed:', result['word'])
    except HTTPException as error:
        print('Application response:', error.status_code, error.detail)
        raise SystemExit(1) from None
    finally:
        api_functions.create_sarvam_client = original


if __name__ == '__main__':
    main()
