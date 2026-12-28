"""Account-scoped references to the PDFs bundled with the app."""
import json
from pathlib import Path
from uuid import NAMESPACE_URL, UUID, uuid5

PDF_DIRECTORY = Path(__file__).with_name("sample_pdfs")
# Both the shelf and the open endpoint use this metadata. The PDFs stay server-side.
CATALOG_PATH = Path(__file__).resolve().parents[1] / "frontend" / "src" / "sampleBooks.json"
CATALOG = {sample["id"]: sample for sample in json.loads(CATALOG_PATH.read_text(encoding="utf-8"))}
# Previously started copies must keep their original PDFs and cached page identities.
LEGACY_SAMPLE_IDS = {"alchemist", "tuesdays-with-morrie", "hamlet"}


def sample_copy_id(user_id: str, sample_id: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"pageling.app/users/{user_id}/samples/{sample_id}")


def sample_copy_path(user_id: str, sample_id: str) -> str:
    return f"{user_id}/samples/{sample_id}.pdf"


def matching_sample_id(user_id: str, book_id: UUID | str, storage_path: str) -> str | None:
    for sample_id in set(CATALOG) | LEGACY_SAMPLE_IDS:
        if storage_path == sample_copy_path(user_id, sample_id) and str(book_id) == str(sample_copy_id(user_id, sample_id)):
            return sample_id
    return None


def bundled_pdf(user_id: str, book_id: UUID, storage_path: str) -> Path | None:
    sample_id = matching_sample_id(user_id, book_id, storage_path)
    return PDF_DIRECTORY / f"{sample_id}.pdf" if sample_id else None
