import os
import io
import fitz
import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from PIL import Image

FIXTURE_DIRS = ["backend/tests/fixtures", "test_fixtures"]

def ensure_dirs():
    for d in FIXTURE_DIRS:
        os.makedirs(d, exist_ok=True)

def save_to_both(filename, content_bytes):
    for d in FIXTURE_DIRS:
        p = os.path.join(d, filename)
        with open(p, "wb") as f:
            f.write(content_bytes)
        print(f"Wrote {len(content_bytes)} bytes to {p}")

def save_text_to_both(filename, text_content):
    for d in FIXTURE_DIRS:
        p = os.path.join(d, filename)
        with open(p, "w", encoding="utf-8") as f:
            f.write(text_content)
        print(f"Wrote text file to {p}")

# 1. Single Column PDF
def make_fixture_01_single_column():
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    text = (
        "Juan Dela Cruz\n"
        "Senior Chemical Process Engineer\n"
        "Pasig City, Metro Manila | juan.delacruz@email.ph | +63 917 123 4567\n\n"
        "PROFESSIONAL SUMMARY\n"
        "Experienced Chemical Process Engineer with 6 years in ceramic tile manufacturing and quality assurance.\n\n"
        "WORK EXPERIENCE\n\n"
        "Process Engineer - Mariwasa Siam Ceramics Inc.\n"
        "January 2021 - Present | Batangas\n"
        "• Optimized kiln firing parameters and reduced gas consumption by 12%.\n"
        "• Implemented Statistical Process Control (SPC) across glaze lines.\n\n"
        "Junior Quality Specialist - San Miguel Packaging\n"
        "June 2018 - December 2020 | Manila\n"
        "• Conducted raw material batch testing and inspection.\n\n"
        "EDUCATION\n\n"
        "B.S. Chemical Engineering\n"
        "Mapua University\n"
        "2014 - 2018\n\n"
        "CORE SKILLS\n"
        "• Statistical Process Control\n"
        "• ISO 9001:2015 Auditing\n"
        "• Root Cause Analysis\n"
        "• Kaizen\n"
        "• Six Sigma\n"
        "• Lean Manufacturing"
    )
    page.insert_textbox(fitz.Rect(50, 50, 545, 800), text, fontsize=10, fontname="helv")
    pdf_bytes = doc.write()
    doc.close()
    save_to_both("fixture_01_single_column.pdf", pdf_bytes)

# 2. Left Sidebar PDF
def make_fixture_02_left_sidebar():
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    left_text = (
        "Maria Teresa Cruz\n"
        "QA Engineer\n\n"
        "CONTACT INFO\n"
        "maria.cruz@techcorp.ph\n"
        "+63 920 987 6543\n"
        "Muntinlupa City\n\n"
        "EDUCATION\n"
        "B.S. Electronics Engineering\n"
        "De La Salle University\n"
        "2015 - 2019\n\n"
        "CORE SKILLS\n"
        "• ISO 9001:2015 Auditing\n"
        "• Statistical Process Control\n"
        "• Root Cause Analysis (8D)\n"
        "• Lean Manufacturing & 5S\n"
        "• Quality Control"
    )
    right_text = (
        "PROFESSIONAL PROFILE\n"
        "Dedicated QA Engineer with extensive experience in semiconductor manufacturing and cleanroom protocols.\n\n"
        "WORK EXPERIENCE\n\n"
        "Quality Assurance Specialist - Amkor Technology Philippines\n"
        "August 2021 - Present | Muntinlupa City\n"
        "• Monitored SMT assembly lines and automated inspection equipment.\n"
        "• Led root cause analysis for customer quality escapes.\n\n"
        "QC Inspector - Toshiba Information Equipment\n"
        "July 2019 - July 2021 | Laguna Technopark\n"
        "• Performed first-article inspection and incoming parts verification."
    )
    page.insert_textbox(fitz.Rect(40, 50, 200, 800), left_text, fontsize=9.5, fontname="helv")
    page.insert_textbox(fitz.Rect(220, 50, 555, 800), right_text, fontsize=9.5, fontname="helv")
    pdf_bytes = doc.write()
    doc.close()
    save_to_both("fixture_02_left_sidebar.pdf", pdf_bytes)

# 3. Right Sidebar PDF
def make_fixture_03_right_sidebar():
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    left_text = (
        "Eduardo Ramos\n"
        "Senior Operations Lead\n\n"
        "PROFESSIONAL SUMMARY\n"
        "Results-driven plant operations leader with 8 years overseeing ceramic and industrial production facilities.\n\n"
        "WORK EXPERIENCE\n\n"
        "Operations Supervisor - Mariwasa Siam Ceramics\n"
        "March 2020 - Present | Sto. Tomas, Batangas\n"
        "• Supervised heavy machinery, press lines, and sorting operations.\n"
        "• Reduced line downtime by 18% via preventive maintenance scheduling.\n\n"
        "Production Team Lead - Holcim Philippines\n"
        "January 2016 - February 2020 | Bulacan\n"
        "• Managed shift operations of 30 technicians."
    )
    right_text = (
        "CONTACT\n"
        "eduardo.ramos@outlook.ph\n"
        "+63 919 444 3322\n"
        "Batangas City\n\n"
        "EDUCATION\n"
        "B.S. Mechanical Engineering\n"
        "University of Santo Tomas\n"
        "2011 - 2015\n\n"
        "CORE SKILLS\n"
        "• Preventive Maintenance\n"
        "• Lean Manufacturing & 5S\n"
        "• Root Cause Analysis\n"
        "• Total Productive Maintenance\n"
        "• Occupational Safety (BOSH)"
    )
    page.insert_textbox(fitz.Rect(40, 50, 360, 800), left_text, fontsize=9.5, fontname="helv")
    page.insert_textbox(fitz.Rect(380, 50, 555, 800), right_text, fontsize=9.5, fontname="helv")
    pdf_bytes = doc.write()
    doc.close()
    save_to_both("fixture_03_right_sidebar.pdf", pdf_bytes)

# 4. Header Banner + Two Columns PDF
def make_fixture_04_banner_two_column():
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    banner_text = (
        "CARLOS MANALO\n"
        "Production & Maintenance Specialist\n"
        "carlos.manalo@gmail.com | +63 918 777 8899 | Quezon City, Metro Manila"
    )
    left_text = (
        "CORE SKILLS\n"
        "• Statistical Process Control\n"
        "• Lean Manufacturing & 5S\n"
        "• ISO 9001:2015 Auditing\n"
        "• SAP ERP\n"
        "• Root Cause Analysis\n\n"
        "EDUCATION\n"
        "B.S. Industrial Engineering\n"
        "Polytechnic University of the Philippines\n"
        "2016 - 2020"
    )
    right_text = (
        "WORK EXPERIENCE\n\n"
        "Maintenance Line Lead - Sunpower Philippines\n"
        "January 2022 - Present | Laguna Technopark\n"
        "• Maintained robotic assembly cells and photovoltaic wafer sorters.\n"
        "• Improved overall equipment effectiveness (OEE) by 8%.\n\n"
        "Production Assistant - Panasonic Manufacturing PH\n"
        "July 2020 - December 2021 | Taytay, Rizal\n"
        "• Monitored component placement lines and solder paste printers."
    )
    page.insert_textbox(fitz.Rect(40, 40, 555, 120), banner_text, fontsize=10, fontname="helv")
    page.insert_textbox(fitz.Rect(40, 140, 240, 800), left_text, fontsize=9.5, fontname="helv")
    page.insert_textbox(fitz.Rect(260, 140, 555, 800), right_text, fontsize=9.5, fontname="helv")
    pdf_bytes = doc.write()
    doc.close()
    save_to_both("fixture_04_banner_two_column.pdf", pdf_bytes)

# 5. Skills in a Table DOCX
def make_fixture_05_skills_table():
    doc = docx.Document()
    doc.add_heading("Angela Bautista", level=1)
    doc.add_paragraph("angela.bautista@gmail.com | +63 917 654 3210 | Makati City")
    doc.add_paragraph("Supply Chain & Procurement Lead with expertise in ERP and supplier quality management.")
    
    doc.add_heading("SKILLS", level=2)
    table = doc.add_table(rows=3, cols=2)
    hdr_cells = table.rows[0].cells
    hdr_cells[0].text = "Category"
    hdr_cells[1].text = "Skills"
    
    row1 = table.rows[1].cells
    row1[0].text = "Technical Skills"
    row1[1].text = "SAP ERP, Inventory Management, Supply Chain Management, Logistics"
    
    row2 = table.rows[2].cells
    row2[0].text = "Quality & Tools"
    row2[1].text = "ISO 9001:2015 Auditing, Root Cause Analysis, Microsoft Excel"
    
    doc.add_heading("WORK EXPERIENCE", level=2)
    doc.add_paragraph("Supply Chain Lead - Ayala Corporation\nMarch 2021 - Present\n• Directed logistics operations and inventory audits.")
    doc.add_paragraph("Procurement Specialist - Megaworld Corp\nAugust 2018 - February 2021\n• Sourced industrial fixtures and supplier contracts.")
    
    doc.add_heading("EDUCATION", level=2)
    doc.add_paragraph("B.S. Business Administration - Ateneo de Manila University (2014 - 2018)")
    
    buf = io.BytesIO()
    doc.save(buf)
    save_to_both("fixture_05_skills_table.docx", buf.getvalue())

# 6. DOCX with Text Boxes
def make_fixture_06_docx_text_boxes():
    doc = docx.Document()
    header = doc.sections[0].header
    hp = header.paragraphs[0]
    hp.text = "RAMON DIAZ | ramon.diaz@yahoo.ph | +63 928 111 2233 | Pasig City"
    
    doc.add_heading("Ramon Diaz", level=1)
    doc.add_paragraph("Civil and industrial engineer seeking to drive plant construction and facility maintenance.")
    
    doc.add_heading("WORK EXPERIENCE", level=2)
    doc.add_paragraph("Plant Facility Engineer - Mariwasa Siam Ceramics\nMay 2021 - Present\n• Oversees factory building structural integrity and safety standards.")
    doc.add_paragraph("Site Engineer - DMCI Holdings\nJune 2018 - April 2021\n• Supervised foundation pouring and concrete testing.")
    
    doc.add_heading("EDUCATION", level=2)
    doc.add_paragraph("B.S. Civil Engineering - University of the Philippines Diliman (2013 - 2018)")
    
    doc.add_heading("SKILLS", level=2)
    doc.add_paragraph("• AutoCAD\n• Project Management\n• Structural Analysis\n• Occupational Safety (COSH)\n• Lean Construction")
    
    buf = io.BytesIO()
    doc.save(buf)
    save_to_both("fixture_06_docx_text_boxes.docx", buf.getvalue())

# 7. Filipino-style Bio-Data PDF
def make_fixture_07_filipino_biodata():
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    text = (
        "BIO-DATA\n\n"
        "PERSONAL DATA\n"
        "Name: Mark Anthony Reyes\n"
        "Present Address: Pasig City, Metro Manila\n"
        "Telephone / Mobile No.: +63 915 222 3344\n"
        "Email Address: mark.reyes@biodata.ph\n"
        "Civil Status: Single\n"
        "Citizenship: Filipino\n\n"
        "EMPLOYMENT OBJECTIVE\n"
        "To secure a position as an Electro-Mechanical Technician where my technical skills in machinery troubleshooting and wiring can be utilized.\n\n"
        "EDUCATIONAL ATTAINMENT\n"
        "Tertiary:\n"
        "Bachelor of Science in Electrical Engineering\n"
        "Technological University of the Philippines\n"
        "2015 - 2020\n\n"
        "WORK EXPERIENCE\n"
        "Electrical Technician - Mariwasa Siam Ceramics Inc.\n"
        "August 2021 - Present | Sto. Tomas, Batangas\n"
        "• Repaired motor control circuits, variable frequency drives, and PLC wiring.\n\n"
        "Apprentice Electrician - Manila Electric Company\n"
        "October 2020 - July 2021 | Pasig City\n"
        "• Assisted in distribution transformer maintenance.\n\n"
        "TRAININGS & SEMINARS / SKILLS\n"
        "• Electrical Wiring & Installation\n"
        "• Programmable Logic Controllers (PLC)\n"
        "• Variable Frequency Drives (VFD)\n"
        "• Preventive Maintenance\n"
        "• Occupational Safety (BOSH)"
    )
    page.insert_textbox(fitz.Rect(50, 40, 545, 800), text, fontsize=9.5, fontname="helv")
    pdf_bytes = doc.write()
    doc.close()
    save_to_both("fixture_07_filipino_biodata.pdf", pdf_bytes)

# 8. Resume with Photo PDF
def make_fixture_08_resume_with_photo():
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    
    # Generate a small image in memory
    img = Image.new('RGB', (100, 100), color=(73, 109, 137))
    img_buf = io.BytesIO()
    img.save(img_buf, format='JPEG')
    page.insert_image(fitz.Rect(40, 40, 120, 120), stream=img_buf.getvalue())
    
    header_text = (
        "Patricia Joy Mendoza\n"
        "Quality Assurance Analyst\n"
        "patricia.mendoza@email.ph | +63 922 888 9900 | Taguig City"
    )
    body_text = (
        "PROFESSIONAL SUMMARY\n"
        "QA Analyst with 5 years in manufacturing and software quality testing.\n\n"
        "WORK EXPERIENCE\n\n"
        "QA Test Lead - Accenture Philippines\n"
        "February 2022 - Present | Taguig City\n"
        "• Led test automation frameworks and sprint delivery.\n\n"
        "QA Analyst - IBM Philippines\n"
        "September 2019 - January 2022 | Quezon City\n"
        "• Executed regression testing and quality audits.\n\n"
        "EDUCATION\n\n"
        "B.S. Information Technology\n"
        "Far Eastern University\n"
        "2015 - 2019\n\n"
        "SKILLS\n"
        "• Quality Assurance\n"
        "• Test Automation\n"
        "• Selenium\n"
        "• Python\n"
        "• JIRA\n"
        "• Agile Methodologies"
    )
    page.insert_textbox(fitz.Rect(140, 40, 555, 120), header_text, fontsize=10, fontname="helv")
    page.insert_textbox(fitz.Rect(40, 140, 555, 800), body_text, fontsize=9.5, fontname="helv")
    pdf_bytes = doc.write()
    doc.close()
    save_to_both("fixture_08_resume_with_photo.pdf", pdf_bytes)

# 9. Comma-Separated Skills TXT
def make_fixture_09_comma_separated_skills():
    text = (
        "Ferdinand Santos\n"
        "Senior Automation Engineer\n"
        "Email: ferdinand.santos@email.ph\n"
        "Phone: +63 927 555 4321\n"
        "Location: Cebu City, Philippines\n\n"
        "WORK EXPERIENCE\n\n"
        "Senior Automation Engineer - Lexmark International Philippines\n"
        "April 2021 - Present | Cebu City\n"
        "• Automated firmware testing and continuous integration.\n\n"
        "Control Systems Engineer - Cebu Mitsumi Inc.\n"
        "January 2018 - March 2021 | Danao City\n"
        "• Designed PLC programs and SCADA monitoring.\n\n"
        "EDUCATION\n\n"
        "B.S. Computer Engineering\n"
        "University of San Carlos\n"
        "2013 - 2017\n\n"
        "SKILLS\n"
        "PLC Programming, SCADA, Python, C++, Industrial Robotics, Lean Manufacturing, Six Sigma"
    )
    save_text_to_both("fixture_09_comma_separated_skills.txt", text)

if __name__ == "__main__":
    ensure_dirs()
    make_fixture_01_single_column()
    make_fixture_02_left_sidebar()
    make_fixture_03_right_sidebar()
    make_fixture_04_banner_two_column()
    make_fixture_05_skills_table()
    make_fixture_06_docx_text_boxes()
    make_fixture_07_filipino_biodata()
    make_fixture_08_resume_with_photo()
    make_fixture_09_comma_separated_skills()
    print("All 9 test fixtures generated successfully!")
