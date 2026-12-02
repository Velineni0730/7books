from docx2pdf import convert
import sys
import os

docx_path = sys.argv[1]
pdf_path = sys.argv[2]

# Convert DOCX to PDF
convert(docx_path, pdf_path)

if os.path.exists(pdf_path):
    print("SUCCESS")
else:
    print("FAILED")