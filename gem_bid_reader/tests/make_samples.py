"""Builds GeM-style sample bid PDFs for tests (layout copied from GeM bid documents:
bilingual labels where the Hindi half turns into junk characters when read back)."""
from reportlab.lib.pagesizes import A4
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.lib import colors
GRID = TableStyle([('GRID', (0, 0), (-1, -1), 0.5, colors.black)])
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.pdfgen import canvas

JUNK = "Ã¤Â¬Ã  "  # what Hindi often becomes after text extraction


def lab(en):
    return JUNK + "/" + en


def cell(text):
    return Paragraph(text, getSampleStyleSheet()["Normal"])


def table_pdf(path):
    st = getSampleStyleSheet()
    doc = SimpleDocTemplate(path, pagesize=A4)
    rows = [
        [lab("Bid End Date/Time"), "15-12-2026 15:00:00"],
        [lab("Bid Opening Date/Time"), "15-12-2026 15:30:00"],
        [lab("Bid Offer Validity (From End Date)"), "120 (Days)"],
        [lab("Ministry/State Name"), "Ministry of Defence"],
        [lab("Department Name"), "Department of Military Affairs"],
        [lab("Organisation Name"), "Indian Army"],
        [lab("Office Name"), "Ordnance Depot Kanpur"],
        [lab("Total Quantity"), "40"],
        [lab("Item Category"), "Desktop Computers (Q2)"],
        [lab("Minimum Average Annual Turnover of the bidder (For 3 Years)"), "25 Lakh (s)"],
        [lab("Years of Past Experience Required for same/similar service"), "3 Year (s)"],
        [lab("MSE Exemption for Years of Experience and Turnover"), "Yes"],
        [lab("Startup Exemption for Years of Experience and Turnover"), "No"],
        [lab("Past Performance"), "30 %"],
        [lab("Estimated Bid Value"), "4800000"],
        [lab("Evaluation Method"), "Total value wise evaluation"],
        [lab("Type of Bid"), "Two Packet Bid"],
        [lab("Bid to RA enabled"), "Yes"],
        [lab("MSE Purchase Preference"), "Yes"],
    ]
    story = [Paragraph("Bid Number/" + JUNK + ": GEM/2026/B/8330528", st["Normal"]), Spacer(1, 8),
             Table([[cell(a), b] for a, b in rows], colWidths=[300, 200], style=GRID), Spacer(1, 12),
             Paragraph("EMD Detail", st["Heading3"]),
             Paragraph("Required/" + JUNK + " Yes", st["Normal"]),
             Table([[lab("Advisory Bank"), lab("EMD Amount")], ["State Bank of India", "96000"]], colWidths=[250, 250], style=GRID),
             Spacer(1, 12), Paragraph("ePBG Detail", st["Heading3"]),
             Paragraph("Required/" + JUNK + " No", st["Normal"])]
    doc.build(story)


def text_pdf(path):
    """No tables: values sometimes on the next line, two labels on one line."""
    c = canvas.Canvas(path, pagesize=A4)
    y = 800
    for line in [
        "Bid Number/" + JUNK + ": GEM/2026/B/8281361",
        lab("Bid End Date/Time") + " 04-12-2026 12:00:00",
        lab("Bid Offer Validity (From End Date)"),
        "90 (Days)",
        lab("Department Name") + " Panchayats and Rural Housing Department Gujarat",
        lab("Minimum Average Annual Turnover of the bidder (For 3 Years)"),
        "1.5 Crore",
        lab("Years of Past Experience Required for same/similar product"),
        "2 Year (s)",
        lab("MSE Exemption for Years of Experience and Turnover") + " No " + lab("Startup Exemption for Years of Experience and Turnover") + " Yes",
        lab("Estimated Bid Value") + " 2,35,00,000",
        "EMD Detail",
        "Required/" + JUNK + " No",
        "ePBG Detail",
        "Required/" + JUNK + " Yes",
        lab("ePBG Percentage(%)") + " 3.00",
    ]:
        c.drawString(40, y, line)
        y -= 18
    c.save()


if __name__ == "__main__":
    table_pdf("table_sample.pdf")
    text_pdf("text_sample.pdf")
