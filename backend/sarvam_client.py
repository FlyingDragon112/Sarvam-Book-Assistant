"""Official Sarvam SDK setup and Document AI response normalization."""
import os
from sarvamai import SarvamAI


def create_sarvam_client(api_key: str | None = None) -> SarvamAI:
    key = api_key or os.environ.get('SARVAM_API_KEY')
    if not key:
        raise ValueError('SARVAM_API_KEY is not configured.')
    return SarvamAI(api_subscription_key=key, timeout=90)


def parse_request(client: SarvamAI, method: str, path: str, **kwargs) -> dict:
    if method == 'POST' and path == '/parse':
        result = client.doc_ai.parse(file=[kwargs['files']['file']],
            idempotency_key=kwargs.get('headers', {}).get('Idempotency-Key'),
            request_options={'max_retries': 0}, **kwargs.get('data', {}))
    elif method == 'GET' and path.endswith('/status'):
        result = client.doc_ai.get_status(job_id=path.split('/')[1], request_options={'max_retries': 0})
    elif method == 'GET' and path.endswith('/results'):
        result = client.doc_ai.get_results(job_id=path.split('/')[1], request_options={'max_retries': 0})
    else:
        raise ValueError('Unsupported Document AI operation.')
    return result.model_dump(mode='json', by_alias=True, exclude_none=True)
