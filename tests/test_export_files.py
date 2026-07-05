import tempfile
import unittest
import zipfile
from pathlib import Path

from app.amazon_agent import write_docx_file, write_pdf_file


class ExportFileTests(unittest.TestCase):
    def test_write_docx_file_creates_valid_openxml_package(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "report.docx"
            write_docx_file(path, "# Report\n\nKnife opportunity report")

            self.assertTrue(path.exists())
            with zipfile.ZipFile(path) as archive:
                self.assertIn("[Content_Types].xml", archive.namelist())
                self.assertIn("word/document.xml", archive.namelist())
                document = archive.read("word/document.xml").decode("utf-8")
                self.assertIn("Knife opportunity report", document)

    def test_write_pdf_file_creates_pdf_binary(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "report.pdf"
            write_pdf_file(path, "# Report\n\nKnife opportunity report")

            self.assertTrue(path.exists())
            self.assertTrue(path.read_bytes().startswith(b"%PDF-"))


if __name__ == "__main__":
    unittest.main()
