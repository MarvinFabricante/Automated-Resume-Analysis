import os
import pytest
from fastapi.testclient import TestClient
from main import app
from app.extractors.file.file_extractor import extract_file_content
from app.utils.exceptions import (
    ResumeAnalysisException,
    EmptyFileError,
    UnreadableScanError,
    PasswordProtectedFileError,
    CorruptedFileError,
    UnsupportedFileTypeError,
)

FIXTURES_DIR = os.path.join(os.path.dirname(__file__), "fixtures")

def fixture_path(name: str) -> str:
    return os.path.join(FIXTURES_DIR, name)

def get_ext(name: str) -> str:
    return os.path.splitext(name)[1].lstrip(".").lower()


class TestResumeExtractionEdgeCases:
    """Tests for all resume file formats and error edge cases at extractor level."""

    def test_docx_extraction_success(self):
        filename = "resume.docx"
        text = extract_file_content(fixture_path(filename), get_ext(filename))
        assert "John Doe" in text
        assert "john.doe@example.com" in text
        assert "FastAPI" in text

    def test_word_pdf_extraction_success(self):
        filename = "resume_word.pdf"
        text = extract_file_content(fixture_path(filename), get_ext(filename))
        assert "John Doe" in text
        assert "john.doe@example.com" in text
        assert "Python" in text

    def test_canva_pdf_extraction_success(self):
        filename = "resume_canva.pdf"
        text = extract_file_content(fixture_path(filename), get_ext(filename))
        assert "John Doe" in text
        assert "john.doe@example.com" in text
        assert "FastAPI" in text

    def test_txt_utf8_extraction_success(self):
        filename = "resume.txt"
        text = extract_file_content(fixture_path(filename), get_ext(filename))
        assert "John Doe" in text
        assert "john.doe@example.com" in text

    def test_txt_utf16_extraction_success(self):
        filename = "resume_utf16.txt"
        text = extract_file_content(fixture_path(filename), get_ext(filename))
        assert "John Doe" in text
        assert "john.doe@example.com" in text

    def test_docx_with_header_table_extraction_success(self):
        filename = "docx_with_header_table.docx"
        text = extract_file_content(fixture_path(filename), get_ext(filename))
        assert "Jane Smith" in text
        assert "Lead Architect" in text
        assert "jane.smith@example.com" in text
        assert "CloudTech" in text

    def test_blank_file_0_bytes_raises_empty_file_error(self):
        filename = "blank.txt"
        with pytest.raises(EmptyFileError) as exc_info:
            extract_file_content(fixture_path(filename), get_ext(filename))
        assert exc_info.value.error_code == "EMPTY_FILE"
        assert exc_info.value.status_code == 400

    def test_blank_spaces_raises_unreadable_scan_error(self):
        filename = "blank_spaces.txt"
        with pytest.raises(UnreadableScanError) as exc_info:
            extract_file_content(fixture_path(filename), get_ext(filename))
        assert exc_info.value.error_code == "UNREADABLE_SCAN"
        assert exc_info.value.status_code == 422

    def test_image_only_pdf_raises_unreadable_scan_error(self):
        filename = "image_only.pdf"
        with pytest.raises(UnreadableScanError) as exc_info:
            extract_file_content(fixture_path(filename), get_ext(filename))
        assert exc_info.value.error_code == "UNREADABLE_SCAN"
        assert exc_info.value.status_code == 422

    def test_password_protected_pdf_raises_password_protected_error(self):
        filename = "password_protected.pdf"
        with pytest.raises(PasswordProtectedFileError) as exc_info:
            extract_file_content(fixture_path(filename), get_ext(filename))
        assert exc_info.value.error_code == "PASSWORD_PROTECTED"
        assert exc_info.value.status_code == 422

    def test_corrupted_pdf_raises_corrupted_file_error(self):
        filename = "corrupted.pdf"
        with pytest.raises(CorruptedFileError) as exc_info:
            extract_file_content(fixture_path(filename), get_ext(filename))
        assert exc_info.value.error_code == "CORRUPTED_FILE"
        assert exc_info.value.status_code == 400

    def test_corrupted_docx_raises_corrupted_file_error(self):
        filename = "corrupted.docx"
        with pytest.raises(CorruptedFileError) as exc_info:
            extract_file_content(fixture_path(filename), get_ext(filename))
        assert exc_info.value.error_code == "CORRUPTED_FILE"
        assert exc_info.value.status_code == 400

    def test_unsupported_file_extension_raises_unsupported_error(self):
        filename = "sample.xyz"
        with pytest.raises(UnsupportedFileTypeError) as exc_info:
            extract_file_content(fixture_path(filename), get_ext(filename))
        assert exc_info.value.error_code == "UNSUPPORTED_FILE_TYPE"
        assert exc_info.value.status_code == 400


class TestResumeUploadEndpointEdgeCases:
    """End-to-end tests for /candidate/parse-resume endpoint with fixtures."""

    @pytest.fixture(scope="class")
    def client(self):
        return TestClient(app)

    def test_api_docx_upload(self, client):
        with open(fixture_path("resume.docx"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("resume.docx", f, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")})
        assert resp.status_code == 200
        assert resp.json().get("filename") is not None

    def test_api_word_pdf_upload(self, client):
        with open(fixture_path("resume_word.pdf"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("resume_word.pdf", f, "application/pdf")})
        assert resp.status_code == 200

    def test_api_canva_pdf_upload(self, client):
        with open(fixture_path("resume_canva.pdf"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("resume_canva.pdf", f, "application/pdf")})
        assert resp.status_code == 200

    def test_api_txt_upload(self, client):
        with open(fixture_path("resume.txt"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("resume.txt", f, "text/plain")})
        assert resp.status_code == 200

    def test_api_txt_utf16_upload(self, client):
        with open(fixture_path("resume_utf16.txt"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("resume_utf16.txt", f, "text/plain")})
        assert resp.status_code == 200

    def test_api_docx_with_header_table_upload(self, client):
        with open(fixture_path("docx_with_header_table.docx"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("docx_with_header_table.docx", f, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")})
        assert resp.status_code == 200

    def test_api_blank_file_returns_400_empty_file(self, client):
        with open(fixture_path("blank.txt"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("blank.txt", f, "text/plain")})
        assert resp.status_code == 400
        data = resp.json()
        assert data.get("error_code") == "EMPTY_FILE"

    def test_api_blank_spaces_returns_422_unreadable_scan(self, client):
        with open(fixture_path("blank_spaces.txt"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("blank_spaces.txt", f, "text/plain")})
        assert resp.status_code == 422
        data = resp.json()
        assert data.get("error_code") == "UNREADABLE_SCAN"

    def test_api_image_only_pdf_returns_422_unreadable_scan(self, client):
        with open(fixture_path("image_only.pdf"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("image_only.pdf", f, "application/pdf")})
        assert resp.status_code == 422
        data = resp.json()
        assert data.get("error_code") == "UNREADABLE_SCAN"

    def test_api_password_protected_returns_422_password_protected(self, client):
        with open(fixture_path("password_protected.pdf"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("password_protected.pdf", f, "application/pdf")})
        assert resp.status_code == 422
        data = resp.json()
        assert data.get("error_code") == "PASSWORD_PROTECTED"

    def test_api_corrupted_pdf_returns_400_corrupted_file(self, client):
        with open(fixture_path("corrupted.pdf"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("corrupted.pdf", f, "application/pdf")})
        assert resp.status_code == 400
        data = resp.json()
        assert data.get("error_code") == "CORRUPTED_FILE"

    def test_api_corrupted_docx_returns_400_corrupted_file(self, client):
        with open(fixture_path("corrupted.docx"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("corrupted.docx", f, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")})
        assert resp.status_code == 400
        data = resp.json()
        assert data.get("error_code") == "CORRUPTED_FILE"

    def test_api_unsupported_file_returns_400_unsupported_file_type(self, client):
        with open(fixture_path("sample.xyz"), "rb") as f:
            resp = client.post("/candidate/parse-resume", files={"file": ("sample.xyz", f, "application/octet-stream")})
        assert resp.status_code == 400
        data = resp.json()
        assert data.get("error_code") == "UNSUPPORTED_FILE_TYPE"
