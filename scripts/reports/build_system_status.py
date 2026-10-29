"""Build the source-only Mind Decode US status report into an editable DOCX.

Run with the document skill's bundled Python and render the result with its
render_docx.py helper before delivering. Runtime images are optional inputs;
neither the generated document nor runtime artwork belongs in source Git.
"""

import argparse
import json
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


def xml_value(parent, tag, **attributes):
    element = OxmlElement(tag)
    for key, value in attributes.items():
        element.set(qn(key), str(value))
    parent.append(element)
    return element


def paragraph(document, text, style=None, size=None):
    result = document.add_paragraph(text, style)
    result.paragraph_format.widow_control = True
    if size:
        for run in result.runs:
            run.font.size = Pt(size)
    return result


def table(document, block):
    result = document.add_table(rows=1, cols=len(block["headers"]))
    result.alignment = WD_TABLE_ALIGNMENT.CENTER
    result.autofit = False
    properties = result._tbl.tblPr
    borders = xml_value(properties, "w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        xml_value(borders, f"w:{edge}", **{"w:val": "single", "w:sz": 5, "w:color": "D9D9D9"})
    margins = xml_value(properties, "w:tblCellMar")
    for edge, amount in (("top", 65), ("bottom", 65), ("left", 100), ("right", 100)):
        xml_value(margins, f"w:{edge}", **{"w:w": amount, "w:type": "dxa"})
    xml_value(result.rows[0]._tr.get_or_add_trPr(), "w:tblHeader")
    all_rows = [block["headers"], *block["rows"]]
    for index, values in enumerate(all_rows):
        row = result.rows[0] if index == 0 else result.add_row()
        xml_value(row._tr.get_or_add_trPr(), "w:cantSplit")
        for column, value in enumerate(values):
            cell = row.cells[column]
            cell.width = Inches(block["widths"][column])
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            fill = "294D51" if index == 0 else ("F1F5F5" if index % 2 else "FFFFFF")
            xml_value(cell._tc.get_or_add_tcPr(), "w:shd", **{"w:fill": fill, "w:val": "clear"})
            current = cell.paragraphs[0]
            current.paragraph_format.space_after = Pt(0)
            current.paragraph_format.line_spacing = 1.05
            if block["headers"][column] in ("Sec", "Current halat", "Latest relevant result"):
                current.alignment = WD_ALIGN_PARAGRAPH.CENTER
            run = current.add_run(value)
            run.font.size = Pt(10)
            run.font.color.rgb = RGBColor.from_string("FFFFFF" if index == 0 else "172426")
            run.bold = index == 0
    # Match the OOXML grid to the explicit cell widths as well as the cell props.
    for column, width in zip(result.columns, block["widths"]):
        column.width = Inches(width)
    spacer = document.add_paragraph()
    spacer.paragraph_format.space_after = Pt(2)
    spacer.paragraph_format.space_before = Pt(0)
    spacer.paragraph_format.line_spacing = 0.2
    spacer.add_run().font.size = Pt(2)


def build(source, target, root):
    content = json.loads(source.read_text(encoding="utf-8"))
    document = Document()
    section = document.sections[0]
    section.page_width, section.page_height = Inches(8.5), Inches(11)
    section.top_margin, section.bottom_margin = Inches(0.65), Inches(0.6)
    section.left_margin, section.right_margin = Inches(0.75), Inches(0.75)
    section.header_distance, section.footer_distance = Inches(0.25), Inches(0.25)

    normal = document.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    normal.font.color.rgb = RGBColor.from_string("172426")
    normal.paragraph_format.space_after = Pt(7)
    normal.paragraph_format.line_spacing = 1.08
    for name, size in (("Title", 25), ("Subtitle", 12), ("Heading 1", 17), ("Heading 2", 12)):
        style = document.styles[name]
        # The bundled Word template can carry a blue bottom rule on Title.
        # This report uses an unadorned black title in both Word and PDF.
        for border in style._element.xpath(".//w:pBdr"):
            border.getparent().remove(border)
        style.font.name = "Calibri"
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor(0, 0, 0)
        style.paragraph_format.space_before = Pt(8 if name == "Heading 2" else 0)
        style.paragraph_format.space_after = Pt(7)
        if name.startswith("Heading"):
            style.font.bold = True
            style.paragraph_format.keep_with_next = True
    for name in ("List Bullet", "List Number"):
        style = document.styles[name]
        style.font.name = "Calibri"
        style.font.size = Pt(11)
        style.paragraph_format.space_after = Pt(6)
        style.paragraph_format.line_spacing = 1.06

    header = section.header.paragraphs[0]
    header.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = header.add_run("MIND DECODE US   |   CREATOR STATUS REPORT")
    run.font.name, run.font.size = "Calibri", Pt(8)
    run.font.color.rgb = RGBColor(0, 0, 0)
    footer = section.footer.paragraphs[0]
    footer.paragraph_format.space_after = Pt(0)
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = footer.add_run(f"{content['date']}  |  PKT  |  Page ")
    run.font.size = Pt(8)
    xml_value(footer._p, "w:fldSimple", **{"w:instr": "PAGE"})

    missing = []
    for page_index, page in enumerate(content["pages"]):
        if page_index:
            document.add_page_break()
        else:
            paragraph(document, content["title"], "Title")
            paragraph(document, content["subtitle"], "Subtitle")
            paragraph(document, f"{content['date']}  |  Snapshot {content['snapshot']}", size=9)
        paragraph(document, page["heading"], "Heading 1")
        for block in page["blocks"]:
            kind = block["type"]
            if kind == "p":
                paragraph(document, block["text"])
            elif kind == "h2":
                paragraph(document, block["text"], "Heading 2")
            elif kind == "table":
                table(document, block)
            elif kind in ("bullets", "steps"):
                for index, text in enumerate(block["items"], start=1):
                    if kind == "bullets":
                        paragraph(document, text, "List Bullet")
                    else:
                        item = paragraph(document, f"{index}. {text}")
                        item.paragraph_format.left_indent = Inches(0.18)
                        item.paragraph_format.first_line_indent = Inches(-0.18)
            elif kind == "source":
                item = paragraph(document, block["text"], size=8.5)
                item.paragraph_format.space_before = Pt(4)
                for run in item.runs:
                    run.italic = True
                    run.font.color.rgb = RGBColor.from_string("43575A")
            elif kind == "image":
                image = root / block["path"]
                if image.is_file():
                    item = document.add_paragraph()
                    item.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    item.paragraph_format.keep_with_next = True
                    item.paragraph_format.space_after = Pt(4)
                    item.add_run().add_picture(str(image), width=Inches(block["width"]))
                    caption = paragraph(document, block["caption"], size=9)
                    caption.alignment = WD_ALIGN_PARAGRAPH.CENTER
                else:
                    missing.append(block["path"])
                    paragraph(document, f"Image unavailable in this checkout. {block['caption']}", size=9)
            elif kind in ("identities", "sources"):
                for label, value in block["items"]:
                    item = document.add_paragraph()
                    item.paragraph_format.space_after = Pt(4 if kind == "sources" else 5)
                    item.paragraph_format.line_spacing = 1.0
                    lead = item.add_run(f"{label}  ")
                    lead.bold = True
                    lead.font.size = Pt(9)
                    run = item.add_run(value)
                    run.font.size = Pt(9 if kind == "sources" else 8.8)
                    if kind == "identities":
                        run.font.name = "Consolas"
            else:
                raise ValueError(f"Unsupported block {kind}")
    document.core_properties.title = content["title"]
    document.core_properties.subject = content["subtitle"]
    document.core_properties.author = "Mind Decode US"
    document.core_properties.keywords = "Creator report, system capabilities, verified progress, Roman Urdu"
    target.parent.mkdir(parents=True, exist_ok=True)
    document.save(target)
    print(json.dumps({"docx": str(target), "planned_pages": len(content["pages"]), "missing_images": missing}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    args = parser.parse_args()
    build(args.source.resolve(), args.out.resolve(), args.root.resolve())
