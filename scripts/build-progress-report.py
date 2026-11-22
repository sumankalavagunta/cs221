"""Build the editable report and print HTML from one content file.

Requires python-docx for --docx. Run the HTML build, then
node scripts/export-progress-report.cjs, then this script with --docx.
"""
from pathlib import Path
import argparse
import html
from html.parser import HTMLParser
import json

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "progress-report"
STEM = "CourseMentor_CS221_Progress_Report_Draft"
DATA = json.loads((OUT / "report-content.json").read_text(encoding="utf-8"))

CAPTION_STUDENT = "Figure 1. Actual student interface and a live GPT-4.1-mini Tensor explanation, captured November 21. The answer cites three imported course passages. This is a developer example, not a participant-study result."
CAPTION_ADMIN = "Figure 2. Actual admin rules panel at mobile width. Built-in boundaries are shown separately from editable teaching options."

CSS = """
@page { size: Letter; margin: 0; }
* { box-sizing: border-box; }
html { background: #e7edf3; }
body { margin: 0; color: #213147; font-family: Arial, sans-serif; font-size: 10pt; line-height: 1.34; }
.page { width: 8.5in; height: 11in; padding: .53in .6in .58in; background: white; margin: 22px auto; position: relative; break-after: page; }
.page:last-child { break-after: auto; }
.running { display: flex; justify-content: space-between; border-bottom: 1px solid #cbd6e1; padding-bottom: 8px; margin-bottom: 15px; color: #45617b; font-size: 8pt; letter-spacing: .5px; }
.running b { color: #17395b; }
.content { width: 100%; }
.footer { position: absolute; left: .6in; right: .6in; bottom: .32in; padding-top: 6px; border-top: 1px solid #cbd6e1; display: flex; justify-content: space-between; color: #65788a; font-size: 7.2pt; }
h1 { font-family: Georgia, serif; font-size: 30pt; line-height: 1.08; margin: 4px 0 8px; color: #123754; }
.subtitle { font-size: 11.8pt; color: #41627b; margin-bottom: 10px; max-width: 6.3in; }
.team { font-size: 9.4pt; font-weight: 700; line-height: 1.5; }
.status { font-size: 8pt; color: #566a7c; margin: 5px 0 14px; }
h2 { font-size: 12.2pt; color: #143d59; margin: 14px 0 7px; font-weight: 700; }
p { margin: 0 0 9px; }
strong { color: #173b56; }
a { color: #165985; text-decoration: none; }
code { font-family: Consolas, monospace; font-size: .94em; overflow-wrap: anywhere; }
table { width: 100%; border-collapse: collapse; font-size: 9.3pt; line-height: 1.29; margin: 8px 0 10px; }
th { background: #eaf0f5; color: #173b56; text-align: left; font-size: 9pt; }
td, th { padding: 7px 9px; border-bottom: 1px solid #dce4eb; vertical-align: top; }
tr:nth-child(even) td { background: #f8fafc; }
td:first-child { width: 28%; }
.p3 td:first-child { width: 40%; }
.p3 table:last-of-type td:first-child { width: 24%; }
.p4 td:first-child { width: 47%; }
.p4 table:last-of-type td:first-child { width: 19%; white-space: nowrap; }
.note { border-left: 3px solid #62a59c; padding: 9px 11px; background: #f0f7f6; font-size: 9pt; line-height: 1.35; margin: 11px 0 8px; }
.flow { width: 100%; display: block; margin: 5px 0 6px; }
.flow-caption { font-size: 8pt; color: #5c7182; margin-bottom: 10px; }
.figures { display: grid; grid-template-columns: 4.35in 2.55in; gap: .3in; margin: 12px 0 10px; align-items: start; }
figure { margin: 0; }
figure img { width: 100%; height: auto; border: 1px solid #d5e1eb; display: block; }
figcaption { margin-top: 7px; font-size: 8.1pt; line-height: 1.33; color: #4e667a; }
.figure-label { font-size: 8pt; font-weight: 700; letter-spacing: .8px; margin-bottom: 5px; color: #296c75; }
ol { margin: 8px 0 10px; padding-left: 21px; }
li { padding-left: 3px; margin-bottom: 6px; }
.p3 { font-size: 9.7pt; }
.p3 table { font-size: 9pt; }
.p3 td,.p3 th { padding: 6px 8px; }
.p4 { font-size: 9.7pt; line-height: 1.31; }
.p4 p { margin-bottom: 7px; }
.p4 table { font-size: 9.1pt; }
.p4 td,.p4 th { padding: 6px 8px; }
.appendix p { font-size: 9.6pt; line-height: 1.4; margin-bottom: 12px; }
@media print { html { background: white; } .page { margin: 0; box-shadow: none; } }
"""


def build_svg():
    rows = [
        [("Source text", "one lecture at a time"), ("Optional model draft", "passages + exact quotes"), ("Admin review / publish", "drafts remain private"), ("MiniLM → Vectra", "local published vectors")],
        [("Student question", "and relevant follow-up"), ("MiniLM retrieval", "up to 3 passages"), ("Rules + OpenRouter", "selected evidence only"), ("Cited explanation", "or clarify / refer")]
    ]
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="214" viewBox="0 0 1080 214" role="img" aria-label="Admin preparation and student retrieval workflow">',
             '<defs><marker id="a" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7 Z" fill="#64829a"/></marker></defs>',
             '<rect width="1080" height="214" fill="white"/>']
    for ri, row in enumerate(rows):
        y = 7 if ri == 0 else 139
        for i, (title, sub) in enumerate(row):
            x = i * 276
            color = '#edf3f8' if ri == 0 else '#edf7f4'
            parts += [f'<rect x="{x+1}" y="{y}" width="249" height="65" rx="8" fill="{color}" stroke="#c7d8e3"/>',
                      f'<text x="{x+125}" y="{y+26}" text-anchor="middle" font-family="Arial" font-size="17" font-weight="bold" fill="#163d59">{html.escape(title)}</text>',
                      f'<text x="{x+125}" y="{y+48}" text-anchor="middle" font-family="Arial" font-size="14" fill="#516b7d">{html.escape(sub)}</text>']
            if i < 3:
                parts.append(f'<path d="M{x+252} {y+32} H{x+272}" stroke="#64829a" stroke-width="2" marker-end="url(#a)"/>')
    parts += ['<path d="M953 74 V102 H401 V134" fill="none" stroke="#64829a" stroke-width="2" stroke-dasharray="5 4" marker-end="url(#a)"/>',
              '<rect x="545" y="89" width="246" height="24" fill="white"/>',
              '<text x="668" y="106" text-anchor="middle" font-family="Arial" font-size="14" fill="#516b7d">published evidence only</text>', '</svg>']
    (OUT / "assets" / "workflow.svg").write_text(''.join(parts), encoding='utf-8')


def block_html(b):
    t = b["type"]
    if t == "hero":
        return f'<h1>{DATA["title"]}</h1><div class="subtitle">{DATA["subtitle"]}</div><div class="team">{DATA["team"]}</div><div class="status">{DATA["status"]}</div>'
    if t == "heading": return f'<h2>{b["text"]}</h2>'
    if t == "p": return f'<p>{b["text"]}</p>'
    if t == "note": return f'<div class="note">{b["text"]}</div>'
    if t == "steps": return '<ol>'+''.join(f'<li>{x}</li>' for x in b['items'])+'</ol>'
    if t == "table":
        return '<table><thead><tr>'+''.join(f'<th>{x}</th>' for x in b['headers'])+'</tr></thead><tbody>'+''.join('<tr>'+''.join(f'<td>{x}</td>' for x in row)+'</tr>' for row in b['rows'])+'</tbody></table>'
    if t == "flow": return '<img class="flow" src="assets/workflow.svg" alt="Admin and student RAG workflow"><p class="flow-caption">Two connected workflows: reviewed course material becomes retrievable evidence for student questions.</p>'
    if t == "figures":
        return f'<div class="figures"><figure><div class="figure-label">STUDENT · ASK AND CONTINUE</div><img src="assets/student-tensors.png" alt="Real student Tensor explanation with citations"><figcaption>{CAPTION_STUDENT}</figcaption></figure><figure><div class="figure-label">ADMIN · TEACHING BOUNDARIES</div><img src="assets/admin-rules.png" alt="Admin always-on tutoring rules"><figcaption>{CAPTION_ADMIN}</figcaption></figure></div>'
    raise ValueError(t)


def build_html():
    build_svg()
    pages = []
    for i, page in enumerate(DATA['pages'], 1):
        appendix = page.get('appendix', False)
        top = 'REFERENCES + DISCLOSURE' if appendix else 'CS221 · IMPACT TRACK · PROGRESS REPORT'
        number = 'Appendix · excluded from body limit' if appendix else f'{i} / 4'
        pages.append(f'<section class="page p{i} {"appendix" if appendix else ""}"><div class="running"><b>COURSEMENTOR AI</b><span>{top}</span></div><main class="content">'+''.join(block_html(b) for b in page['blocks'])+f'</main><div class="footer"><span>Tensor Titans · AI-assisted working draft · 21 Nov 2026</span><span>{number}</span></div></section>')
    (OUT / f'{STEM}.html').write_text('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>CourseMentor AI — progress-report working draft</title><style>'+CSS+'</style></head><body>'+''.join(pages)+'</body></html>', encoding='utf-8')


def build_docx():
    from docx import Document
    from docx.shared import Inches, Pt, RGBColor
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.opc.constants import RELATIONSHIP_TYPE as RT

    class Inline(HTMLParser):
        def __init__(self, paragraph):
            super().__init__(); self.p = paragraph; self.tags = []; self.link = None
        def handle_starttag(self, tag, attrs):
            self.tags.append(tag)
            if tag == 'a': self.link = dict(attrs).get('href')
        def handle_endtag(self, tag):
            if tag in self.tags: self.tags.remove(tag)
            if tag == 'a': self.link = None
        def handle_data(self, text):
            if not text: return
            run = self.p.add_run(text)
            run.bold = 'strong' in self.tags
            run.italic = 'em' in self.tags
            if 'code' in self.tags: run.font.name = 'Consolas'; run.font.size = Pt(9)
            if self.link:
                run.font.color.rgb = RGBColor.from_string('165985')
                link = OxmlElement('w:hyperlink')
                link.set(qn('r:id'), self.p.part.relate_to(self.link, RT.HYPERLINK, is_external=True))
                link.append(run._r); self.p._p.append(link)

    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Inches(8.5); sec.page_height = Inches(11)
    sec.top_margin = Inches(.58); sec.bottom_margin = Inches(.58)
    sec.left_margin = Inches(.6); sec.right_margin = Inches(.6)
    sec.header_distance = Inches(.26); sec.footer_distance = Inches(.26)
    normal = doc.styles['Normal']
    normal.font.name = 'Arial'; normal.font.size = Pt(9.5)
    normal.font.color.rgb = RGBColor.from_string('213147')
    normal.paragraph_format.line_spacing = 1.15
    normal.paragraph_format.space_after = Pt(6)
    for name, size in [('Heading 1', 12), ('Heading 2', 11)]:
        st = doc.styles[name]; st.font.name = 'Arial'; st.font.size = Pt(size)
        st.font.color.rgb = RGBColor.from_string('143D59')
        st.paragraph_format.space_before = Pt(10); st.paragraph_format.space_after = Pt(5)
    doc.styles['Caption'].font.name = 'Arial'; doc.styles['Caption'].font.size = Pt(8)
    doc.styles['Caption'].font.color.rgb = RGBColor.from_string('4E667A')
    header = sec.header.paragraphs[0]
    header.add_run('COURSEMENTOR AI  /  CS221 IMPACT TRACK').bold = True
    header.runs[0].font.size = Pt(8)
    footer = sec.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    footer.add_run('AI-assisted working draft · 21 Nov 2026   |   ')
    field = OxmlElement('w:fldSimple'); field.set(qn('w:instr'), 'PAGE'); footer._p.append(field)
    for r in footer.runs: r.font.size = Pt(8)
    doc.core_properties.title = 'CourseMentor AI — Progress Report Working Draft'
    doc.core_properties.author = 'Suman Kumar Kalavagunta; Vivek Kumar Reddy Yaramada'
    doc.core_properties.comments = 'Substantial AI-assisted drafting; see disclosure. PDF has four body pages plus appendix. Editable Word layout may reflow.'

    def para(text, parent=doc, style=None):
        p = parent.add_paragraph(style=style); Inline(p).feed(text); return p
    def shade(cell, fill):
        shd = OxmlElement('w:shd'); shd.set(qn('w:fill'), fill); cell._tc.get_or_add_tcPr().append(shd)
    def table(headers, rows):
        tb = doc.add_table(rows=1, cols=len(headers)); tb.alignment = WD_TABLE_ALIGNMENT.CENTER
        tb.autofit = False
        widths = ([3.5, 1.9, 1.9] if len(headers) == 3 else
                  [1.35, 5.95] if headers[0].startswith('Dates') else
                  [1.75, 5.55] if headers[0] == 'Goal' else [2.95, 4.35])
        for column, width in zip(tb.columns, widths): column.width = Inches(width)
        tb.style = 'Light Shading Accent 1'
        for i, text in enumerate(headers):
            c = tb.rows[0].cells[i]; c.text = text; shade(c, 'EAF0F5')
            for r in c.paragraphs[0].runs: r.bold = True
        for values in rows:
            for c, text in zip(tb.add_row().cells, values):
                c.text = ''; Inline(c.paragraphs[0]).feed(text); c.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
        for row in tb.rows:
            trpr = row._tr.get_or_add_trPr(); trpr.append(OxmlElement('w:cantSplit'))
            for c, width in zip(row.cells, widths):
                c.width = Inches(width)
                for p in c.paragraphs:
                    p.paragraph_format.space_after = Pt(4); p.paragraph_format.space_before = Pt(3)
                    p.paragraph_format.line_spacing = 1.08
                    for run in p.runs: run.font.size = Pt(9)
        doc.add_paragraph().paragraph_format.space_after = Pt(0)

    for i, page in enumerate(DATA['pages']):
        if i: doc.add_page_break()
        for b in page['blocks']:
            kind = b['type']
            if kind == 'hero':
                p = doc.add_paragraph(); r = p.add_run(DATA['title']); r.font.name = 'Georgia'; r.font.size = Pt(28); r.font.color.rgb = RGBColor.from_string('123754')
                para(DATA['subtitle']); p = para(DATA['team']); p.runs[0].bold = True
                p = para(DATA['status']); p.runs[0].font.size = Pt(8)
            elif kind == 'heading': doc.add_heading(b['text'], level=1)
            elif kind == 'p': para(b['text'])
            elif kind == 'note':
                p = para(b['text']); p.paragraph_format.space_before = Pt(5)
                for r in p.runs: r.font.size = Pt(8.5); r.italic = True
            elif kind == 'steps':
                for n, item in enumerate(b['items'], 1): para(f'{n}. {item}')
            elif kind == 'table': table(b['headers'], b['rows'])
            elif kind == 'flow':
                doc.add_picture(str(OUT / 'assets' / 'workflow.png'), width=Inches(7.25))
                para('Two connected workflows: reviewed course material becomes retrievable evidence for student questions.', style='Caption')
            elif kind == 'figures':
                tb = doc.add_table(rows=1, cols=2); tb.autofit = False
                tb.columns[0].width = Inches(4.6); tb.columns[1].width = Inches(2.65)
                for cell, label, src, width, caption in [
                    (tb.cell(0,0), 'STUDENT · ASK AND CONTINUE', 'student-tensors.png', 4.35, CAPTION_STUDENT),
                    (tb.cell(0,1), 'ADMIN · TEACHING BOUNDARIES', 'admin-rules.png', 2.45, CAPTION_ADMIN)]:
                    p = cell.paragraphs[0]; r=p.add_run(label); r.bold=True; r.font.size=Pt(8)
                    cell.add_paragraph().add_run().add_picture(str(OUT / 'assets' / src), width=Inches(width))
                    para(caption, parent=cell, style='Caption')
            else: raise ValueError(kind)
    path = OUT / f'{STEM}.docx'
    doc.save(path)
    print(path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--docx', action='store_true'); args = parser.parse_args()
    if args.docx: build_docx()
    else: build_html(); print(OUT / f'{STEM}.html')
