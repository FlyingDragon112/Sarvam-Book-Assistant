"""Optional API diagnostics using a one-second silent WAV, not user audio."""
import io
import os
import wave
import tempfile
from pathlib import Path
from backend.app import api_functions as api
from sarvamai.core.api_error import ApiError


def main():
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(16000)
        audio.writeframes(b'\0\0' * 16000)
    buffer.seek(0)
    try:
        result = api.create_sarvam_client().speech_to_text.transcribe(
            file=('silence.wav', buffer, 'audio/wav'), model='saaras:v4',
            mode='codemix', language_code='unknown', request_options={'max_retries': 0})
        print('API accepted WAV. Transcript characters:', len(result.transcript))
    except ApiError as error:
        print('Upstream status:', error.status_code)
        print('Upstream details:', str(error.body).replace(os.environ['SARVAM_API_KEY'], '[redacted]')[:2000])
        raise SystemExit(1) from None
    webm = Path(tempfile.gettempdir()) / 'pageling-saaras-silence.webm'
    if webm.exists():
        for mime in ('audio/webm;codecs=opus', 'audio/webm'):
            try:
                result = api.create_sarvam_client().speech_to_text.transcribe(
                    file=('silence.webm', io.BytesIO(webm.read_bytes()), mime), model='saaras:v4',
                    mode='codemix', language_code='unknown', request_options={'max_retries': 0})
                print('API accepted:', mime, 'Transcript characters:', len(result.transcript))
            except ApiError as error:
                print('Rejected:', mime, 'status:', error.status_code,
                    'details:', str(error.body).replace(os.environ['SARVAM_API_KEY'], '[redacted]')[:1500])


if __name__ == '__main__':
    main()
