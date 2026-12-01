"""Build report preparation materials; no participant results invented.

python-docx is required for --docx. PDF export: node scripts/export-final-package.cjs.
The workbook is a writing framework. The optional plain-language report is
explicitly AI-drafted working prose, generated only after the user's request.
"""
from pathlib import Path
import argparse, html, json, shutil

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs' / 'final-package'
ASSETS = OUT / 'assets'
STAMP = '1 December 2026'
TEAM = 'Suman Kumar Kalavagunta & Vivek Kumar Reddy Yaramada'
STUDENT = 'https://coursementor-ai.vercel.app/student'
ADMIN = 'https://coursementor-ai.vercel.app/admin'
REPO = 'https://github.com/sumankalavagunta/cs221'

def p(text): return {'type':'p','text':text}
def note(text): return {'type':'note','text':text}
def h(text): return {'type':'heading','text':text}
def steps(*items): return {'type':'steps','items':list(items)}
def table(headers, rows): return {'type':'table','headers':headers,'rows':rows}
def write(text, lines=3): return {'type':'write','text':text,'lines':lines}
def figure(src, caption, width=6.7): return {'type':'figure','src':src,'caption':caption,'width':width}

REFERENCES = [
 ('[1]', 'Lewis, P., et al. (2020). Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks. NeurIPS 33.', 'https://arxiv.org/abs/2005.11401'),
 ('[2]', 'Liu, R., Zenke, C., Liu, C., Holmes, A., Thornton, P., & Malan, D. J. (2024). Teaching CS50 with AI: Leveraging Generative Artificial Intelligence in Computer Science Education. SIGCSE 2024, 750–756. doi:10.1145/3626252.3630938.', 'https://cs.harvard.edu/malan/publications/V1fp0567-liu.pdf'),
 ('[3]', 'Google. (n.d.). Use chat in Gemini Notebook. Official help reached from the NotebookLM documentation URL. Accessed December 1, 2026.', 'https://support.google.com/notebooklm/answer/16179559?hl=en'),
 ('[4]', 'Sentence Transformers. (n.d.). all-MiniLM-L6-v2 [Model card]. Hugging Face. Accessed December 1, 2026.', 'https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2'),
 ('[5]', 'Xenova. (n.d.). all-MiniLM-L6-v2 [ONNX model weights and model card]. Hugging Face. Accessed December 1, 2026.', 'https://huggingface.co/Xenova/all-MiniLM-L6-v2'),
 ('[6]', 'Stevenic and contributors. (n.d.). Vectra: A local vector database for Node.js [Software]. Accessed December 1, 2026.', 'https://github.com/Stevenic/vectra'),
 ('[7]', 'OpenRouter. (n.d.). Provider Routing [Documentation]. Accessed December 1, 2026.', 'https://openrouter.ai/docs/guides/routing/provider-selection'),
 ('[8]', 'Vercel. (n.d.). Vercel Blob: JavaScript SDK reference [Documentation]. Accessed December 1, 2026.', 'https://vercel.com/docs/vercel-blob/using-blob-sdk'),
 ('[9]', 'Stanford CS221. (2026). Final Project Guidelines: Impact Track. Accessed December 1, 2026.', 'https://stanford-cs221.github.io/autumn2026/project-impact.html'),
]

REPORT = {'title':'Final report workbook', 'subtitle':'CourseMentor AI · a deployed course-grounded tutoring system', 'body_pages':8, 'pages':[
 {'title':'1. Problem and motivation', 'blocks':[
   {'type':'hero','text':'CourseMentor AI','subtitle':'Final report workbook · CS221 Impact Track'},
   p(TEAM + ' · Tensor Titans · Due 4 December 2026'),
   note('WRITING FRAMEWORK, NOT A FINISHED REPORT. Facts, prompts, figures and reference notes are supplied for student-authored writing. Replace writing boxes with your own prose. External app users so far: 0. Do not present this workbook as a completed study.'),
   h('Verified scope and audience'),
   table(['Evidence item','What is supported'],[
     ['Intended audience','CS221 students seeking course-specific conceptual explanations; an administrator prepares the shared material.'],
     ['Problem focus','Finding an explanation at the right level while keeping help connected to course evidence and assignment boundaries.'],
     ['Delivered system','Public student tutor and authenticated admin portal on Vercel; working retrieval, model calls, citations and source lifecycle.'],
     ['Current limits','Two published sources: Tensors and Search, 75 passages. No demonstrated learning gain or time saving yet.'],
   ]),
   h('Early needs research — before app testing'),
   table(['Earlier conversation','Paraphrase from the supplied proposal summary'],[
     ['One student','Rapid topic changes or unclear questions can create confusion; simpler examples help; repeated model explanations are frustrating.'],
     ['One course assistant','Course context matters. Conceptual hints or walkthroughs may help; official rules, assignment requirements and exam scope should go to staff.'],
   ]),
   note('These are paraphrases of prior team-provided summaries, not verbatim quotations or observations of people using CourseMentor. Confirm the summaries against your notes. Names are omitted here.'),
   write('Write 150–200 words: define the student problem, connect it to the early conversations, state the bounded audience, and distinguish delivered capability from unmeasured impact.',3),
 ]},
 {'title':'2. Existing solutions and related work','blocks':[
   h('Primary-source research notes'),
   table(['System / work','Supported connection','Comparison to develop'],[
     ['NotebookLM documentation [3]','Source-based chat, selectable sources and inspectable citations. The accessed help now uses the name Gemini Notebook.','CourseMentor focuses on a shared admin-published collection and a separate student experience. Do not claim these features are unique or that competing controls are absent.'],
     ['CS50 Duck [2]','Tutoring guidance, course-caption retrieval, and staff oversight are established ideas. The 2024 paper describes Ada embeddings and ChromaDB.','CourseMentor uses MiniLM/Vectra and prompted classification plus review. Do not claim superiority or unique invention of RAG/human review.'],
     ['RAG literature [1]','Retrieval supplies external evidence to a generator. The paper studies trained RAG architectures.','This project reuses pretrained models and builds an application pipeline; it does not reproduce the paper’s training or evaluation.'],
     ['MiniLM / ONNX [4,5]','384-dimensional semantic embeddings; ONNX version supports Transformers.js.','Explain why small CPU inference fits the small course corpus. The threshold and chunking are application choices, not established optimal values.'],
   ]),
   h('Claims to support with your own analysis'),
   steps('Identify the intended use that CourseMentor serves; avoid a long feature checklist.',
         'Explain the trade-off between manageable course context and incomplete retrieval.',
         'Describe the tutor constraints as intended behavior with observed limitations, rather than guaranteed compliance.'),
   write('Write 180–250 words using references [1]–[5]. Explain what you reused, the application choices you made, and the gap you targeted. No comparative user study was conducted.',5),
   note('Reference notes are background research. They do not show that CourseMentor is more accurate, safer, faster, or more useful than another product.'),
 ]},
 {'title':'3. Main approach and AI methods','blocks':[
   figure('architecture.svg','Figure 1. Implemented admin and student flows. LLM drafting is optional; the deployed collection currently contains imported source text. RAG adds context at inference time, without training the models.'),
   table(['Component','Recorded configuration'],[
     ['Source preparation','Original text split near 900 characters, without overlap. Optional model generation produces 1–24 passages with exact supporting source quotes. Review and publication are separate actions.'],
     ['Semantic retrieval','Xenova/all-MiniLM-L6-v2; q8 CPU inference; mean pooling and normalization; 384 dimensions. Vectra searches up to 3 passages with cosine similarity ≥0.30. [4–6]'],
     ['Language model','Administrator selects an OpenRouter model. Recorded live demonstrations use openai/gpt-4.1-mini. OpenRouter routes API requests; it is not the model. [7]'],
     ['Tutoring controls','Local rules, request classification, answer generation, citation checks and a separate completion-review call. Classification/review use the same selected model; no custom classifier was trained.'],
     ['Deployment','Next.js/React/TypeScript on Vercel. Private Blob stores the knowledge, vectors, settings and model connection. Temporary function files are working copies. [8]'],
   ]),
   write('Write 180–250 words: explain semantic retrieval versus keyword search, the purpose of the three model calls, and why adding documents does not train a model.',3),
 ]},
 {'title':'4. Working system and concrete use','blocks':[
   {'type':'figures','items':[
     {'src':'student-live.png','caption':'Figure 2. Actual deployed student interface: a tensor explanation with citations. Development capture, November 30; not a study participant’s session.'},
     {'src':'admin-live.png','caption':'Figure 3. Actual authenticated admin interface: 2 published sources and 75 indexed passages. No admin key is shown.'},
   ]},
   h('Walkthrough facts to describe'),
   steps('Admin imports one lecture or pastes actual content, optionally generates passages, checks provenance, and publishes.',
         'Student asks a conceptual question, receives a checked explanation, and can inspect supporting sources or ask a follow-up.',
         'An explicit request for finished graded work receives a boundary. A question without qualifying evidence receives an insufficient-evidence response.'),
   write('Write 120–180 words following one student’s intended experience. Describe these screenshots as developer demonstrations; do not invent a participant narrative.',3),
   note('Full-resolution screenshot files are in assets/. Use the live app for the video; screenshots are evidence of implementation, not evidence of usefulness.'),
 ]},
 {'title':'5. User feedback study','blocks':[
   note('Current evidence: early needs conversations with one student and one CA; informal team walkthroughs; zero external app users. A completed user feedback study is still missing.'),
   table(['Required study information','Your actual record'],[
     ['Participants and recruitment','[Record actual count, relevant background, recruitment channel, dates and voluntary consent. Do not count the team as independent participants.]'],
     ['Tasks and procedure','[Record actual conceptual tasks, tool/baseline, condition order, session length and what participants were asked to do.]'],
     ['Observations','[Record successful steps, failures, unexpected behavior and facilitator help. Preserve negative observations.]'],
     ['Themes and quotations','[Group genuine comments into themes; use exact words only with permission. Prior proposal summaries are not direct quotes.]'],
     ['Changes from feedback','[For each change: observation → design decision → implementation/check. Label unimplemented suggestions as proposed.]'],
   ]),
   h('Prepared study option'),
   p('The separate study kit supports a small voluntary study with original concept tasks. It compares course materials alone with CourseMentor. This is a change from the progress report’s proposed basic-RAG baseline; describe that change and its limited interpretation if you use it.'),
   write('After collecting evidence, write 200–300 words covering who participated, what they did, and the strongest positive and negative themes. Include real quotes with participant IDs, not names.',4),
   note('If testing remains incomplete, state the actual participation and absence of outcomes. Initial interviews can support motivation but cannot substitute for observing app use. Discuss the gap with your mentor; do not present recruitment as completed testing.'),
 ]},
 {'title':'6. Results and analysis','blocks':[
   h('Progress criteria: evidence available now'),
   table(['Original criterion','Current status / evidence needed'],[
     ['≥20% lower median time to useful, permitted next step','Not measured. Requires task timings, success rubric and an identified baseline; preserve failed/capped tasks.'],
     ['No drop in understanding; usefulness median ≥4/5','Not measured. Requires actual task rubric scores and user ratings. Interface thumbs-up buttons are not collected study results.'],
     ['≥90% supported answers; zero leaks on reviewed cases','Not established. No staff-reviewed support benchmark. Known isolated model-review false approvals prevent claiming guaranteed assignment protection.'],
     ['Reliability: retrieval, failures, latency','Development checks exist; no representative current-corpus benchmark, provider failure rate, or end-to-end latency distribution.'],
   ]),
   h('Engineering evidence — separate from user impact'),
   table(['Recorded check','Result and interpretation'],[
     ['November 30 regression checks','81 application/API tests and 52 local-service tests passed; 1 Windows symlink test skipped. Both deployment/local builds passed.'],
     ['Live hosted workflow','Cited answer; authenticated admin; mobile layout; temporary source generated, published, excluded and deleted. Original 2 sources / 75 passages remained.'],
     ['Legacy retrieval smoke set','19 Mountain Car passages, 8 in-scope queries: semantic Hit@3 = 6/8; keyword = 3/8. Mean Recall@3 = 0.6875 vs 0.3125; unrelated abstention = 1/1 each.'],
   ]),
   note('The November 16 retrieval set was author-created during development, not held out, and differs from the deployed Tensors/Search corpus. Test pass counts and one successful demo do not measure learning, time savings or compliance accuracy.'),
   write('Write 150–250 words: report actual measurements, denominators and failures, then separate what those measurements establish from what remains unknown. Add the study results only after collection.',3),
 ]},
 {'title':'7. Discussion and future work','blocks':[
   h('Observed engineering lessons'),
   table(['Observed issue','Implemented response','Remaining limitation'],[
     ['Assignment result leaked after rephrasing','Stronger local task checks, bounded conversation context, model request classification and completion review.','Same-model review can approve forbidden results. A broader staff-reviewed set is still needed.'],
     ['New topic borrowed earlier context','Fresh named topics search independently; recognized referential follow-ups borrow prior context.','Heuristics can miss references; top-3 similarity does not prove sufficient evidence.'],
     ['Generation confused with publication','Separate Draft, Published and Excluded states; explicit publication and deletion.','Independent admin usability has not been measured.'],
     ['Local files unsuitable for hosted persistence','Private Blob snapshot, conditional versioned writes, and atomic content/vector publication.','Shared admin key; no separate instructor accounts or distributed rate limiting.'],
     ['Native inference packaging and citation formats','Linux CPU runtime tracing, compatible dependencies, strict citation normalization and validation.','Cold starts and invalid model outputs still affect availability.'],
   ]),
   h('Priorities to evaluate, not completed features'),
   steps('Collect real student observations and staff-reviewed evidence/assignment cases.',
         'Tune retrieval against reviewed paraphrases; test chunk length and missing-topic abstention.',
         'Measure learner usefulness before expanding the corpus or adding a learned student model.',
         'Add individual admin accounts and usage controls before broader institutional deployment.'),
   write('Write 150–220 words: pick two meaningful failures, explain what they taught you, and connect the next improvements to evidence. Distinguish implemented fixes from proposed work.',4),
 ]},
 {'title':'8. Ethics, code and authorship','blocks':[
   table(['Issue','Implemented mitigation / proposed improvement'],[
     ['Assignment answers and overreliance','Rules, bounded hints and model checks are implemented but fallible. Proposed: staff-reviewed cases, clearer escalation, periodic audits and transfer questions.'],
     ['Unsupported or misleading explanations','Published-only retrieval, citations and no-evidence abstention. Proposed: review whether each claim follows from its source and collect false-refusal/unsupported-answer cases.'],
     ['Content permissions and privacy','External-processing authorization, server-held credentials, private Blob and bounded context. Proposed: instructor approval for every material type; consent and pseudonyms in studies. An admin checkbox is not proof of permission.'],
     ['Stored conversations, access and costs','Browser-local conversations/feedback; authenticated admin; provider data_collection=deny request. Proposed: clear retention guidance, individual accounts and distributed usage limits. Deleting a source does not erase earlier exports/conversations.'],
     ['Unequal access and accessibility','Browser-based mobile layout exists. Proposed: test with different learners, screen readers and low-bandwidth connections; record failures rather than assuming equal benefit.'],
   ]),
   write('Write 120–180 words connecting at least two risks to this system’s actual data flow and limitations. For every issue you discuss, identify a mitigation and whether it is implemented.',2),
   h('Code and deployment'),
   p('Code and run instructions: ' + REPO + '\nStudent system: ' + STUDENT + '\nAdmin portal: ' + ADMIN),
   note('The GitHub repository is private. Obtain the mentor’s GitHub ID and grant access; the public student URL does not require repository access. Do not include admin/provider keys in the report or video.'),
   h('Authorship facts supplied by the team'),
   table(['Author','User-confirmed contribution'],[
     ['Suman Kumar Kalavagunta','Development focus; joint discussion of project ideas.'],
     ['Vivek Kumar Reddy Yaramada','User outreach and initial feedback collection; joint discussion of project ideas.'],
   ]),
   p('[Write and jointly verify your authorship statement. Add specific work only if accurate. Include a precise AI-use disclosure; Appendix A supplies an inventory.]'),
 ]},
 {'title':'References','appendix':True,'blocks':[
   note('Primary-source bibliography for your writing. Cite only the sources you actually use; check their relevance to each claim.'),
   *[{'type':'reference','text':f'{number} {citation}','url':url} for number,citation,url in REFERENCES],
 ]},
 {'title':'Appendix A · writing and disclosure checklist','appendix':True,'blocks':[
   h('AI-use inventory to verify and disclose in your own words'),
   table(['Stage','Evidence to account for'],[
     ['Ideation and implementation','OpenAI Codex assisted with architecture, code, debugging, tests and Vercel deployment. Do not describe this as only grammar correction.'],
     ['Earlier materials','The earlier fixed Mountain Car seed and substantial proposal/progress working-draft text involved AI assistance. The current student collection is separate from the 19-passage legacy seed.'],
     ['Final preparation','This workbook, evidence organization, reference research, diagrams, layout, study kit and demo aids were prepared with AI assistance. Student-authored narrative and real study evidence still need to be added.'],
     ['Models inside the system','Pretrained MiniLM creates embeddings. The selected OpenRouter model can draft source-grounded passages and classify, generate and review tutor responses. No model was trained/fine-tuned for this project.'],
     ['Experiments and users','Identify which checks used real model calls, which used deterministic mocks, who reviewed results, and who actually used the app. No participant results or quotes were generated for this workbook.'],
   ]),
   write('Write the disclosure paragraph(s) covering the precise role of each tool at this stage. Remove any inaccurate statement, but do not omit significant AI assistance. Disclosure does not change the course writing rule.',3),
   h('Before exporting the student-authored report'),
   steps('Replace every writing prompt and bracketed placeholder with your own text or an explicit missing-evidence statement.',
         'Use actual study counts, task outcomes, quotes with consent, and limitations; do not convert interview summaries into quotations.',
         'Keep the body within 5–10 pages after editing. References and this appendix are separate. Word pagination can reflow.',
         'Check links, author names, references, diagram labels and figure captions. Confirm private repository access with the mentor.',
         'Record your own narration and show actual system behavior. State the study gap if it remains. Submit the final report/video by December 4.'),
 ]},
]}

DEMO = {'title':'Five-minute demo outline','subtitle':'Recording plan · use your own voice','pages':[
 {'title':'Demo storyboard · 0:00–2:45','blocks':[
   {'type':'hero','text':'Show one learning journey','subtitle':'Five minutes · student experience first'},
   note('Use your own words and actual app responses. The separate WEBM contains silent rehearsal visuals. The times below approximately match that recording. Its unrelated-question step remains pending; do not narrate it as successful abstention. Update the study segment if new testing occurs.'),
   table(['Time','On screen','Speaking prompts'],[
     ['0:00–0:25','Title / student landing page','Audience: CS221 students. Problem: finding a course-specific explanation without getting completed assignment work. State the scope: Tensors and Search.'],
     ['0:25–1:25','Tensor question, live answer and Sources','Describe retrieval of a few published passages. Explain what citation linking establishes, and that it does not prove every sentence is supported.'],
     ['1:25–2:15','Ask for a simpler everyday analogy','Show how follow-up context changes the explanation. This is a prompted teaching strategy, not a trained student-mastery model.'],
     ['2:15–2:30','Ask for a finished graded assignment answer','Show the boundary response. Explain that guardrails reduce risk but are fallible; do not promise perfect compliance.'],
     ['2:30–2:45','Unrelated question remains pending','The request did not finish within this recording slot. Acknowledge latency/availability; this segment does not demonstrate successful abstention.'],
   ]),
   h('Before pressing Record'),
   steps('Open only the deployed app and presentation assets; close tabs that show keys, .dev.vars, provider settings or private messages.',
         'Check the model is ready and the intended sources are published. Keep a browser recording at 1280×720 or higher.',
         'Use original concept questions, not an actual graded assignment. Do not stage a model answer or claim a pre-recorded response is live.',
         'Aim for approximately 550–650 spoken words overall. Leave time for typing and response generation.'),
 ]},
 {'title':'Demo storyboard · 2:45–5:00','blocks':[
   table(['Time','On screen','Speaking prompts'],[
     ['2:45–3:20','Admin source collection and source preview','Briefly show reviewed publication and 2 sources / 75 passages. Explain optional model generation versus publication. Avoid touring every setting.'],
     ['3:20–4:05','Architecture diagram','MiniLM embeddings → Vectra cosine search → prompted request classification, generation and answer review using the selected OpenRouter model. No fine-tuning. Mention private hosted persistence.'],
     ['4:05–4:35','Feedback evidence card','Current honest version: earlier student/CA needs conversations; no external app testing yet. If new testing occurs, use real counts, one theme and an exact consented quote.'],
     ['4:35–5:00','Lessons and next evidence','One engineering lesson, one limitation, one next step. Examples: paraphrased homework risk; source-grounding failures; collect real learner outcomes. Mention the deployed URL.'],
   ]),
   h('Evidence boundaries for narration'),
   table(['You can substantiate','You cannot claim from current evidence'],[
     ['Deployed system, real model responses, retrieval, citations and admin publishing/deletion.','Proven learning gains, 20% time savings, ≥90% supported answers, or perfect assignment protection.'],
     ['Early needs research: one student and one CA, summarized in the proposal.','Those interviewees used or endorsed CourseMentor, unless they actually did and you have a record.'],
     ['Internal tests and a small legacy retrieval comparison.','A comprehensive external feedback study or a benchmark against NotebookLM/CS50 Duck.'],
   ]),
   note('The supplied clip preserves the live response waits and the unfinished question. Only the surplus closing-card hold is trimmed to fit five minutes. If you make further edits to remove waiting, label those time cuts.'),
   p('Demo: ' + STUDENT + '\nCode: ' + REPO),
 ]},
]}

CSS = '''
@page { size: Letter; margin: 0; }
* { box-sizing: border-box; }
body { margin:0; color:#22364c; background:#e9eef5; font:10.4pt/1.38 Arial,sans-serif; }
.page { width:8.5in; height:11in; padding:.53in .6in .57in; margin:20px auto; background:#fff; position:relative; break-after:page; }
.page:last-child { break-after:auto; }
.running { border-bottom:1px solid #cfdae7; padding-bottom:9px; margin-bottom:16px; display:flex; justify-content:space-between; color:#5d738a; font-size:8pt; letter-spacing:.6px; }
.running b { color:#214f79; }
.footer { position:absolute; bottom:.25in; left:.6in; right:.6in; border-top:1px solid #cfdae7; padding-top:6px; display:flex; justify-content:space-between; font-size:7.7pt; color:#64778b; }
h1 { font:29pt/1.08 Georgia,serif; color:#193d60; margin:4px 0 9px; }
h2 { font-size:13.8pt; line-height:1.2; color:#244b70; margin:12px 0 9px; }
h3 { font-size:11.5pt; color:#245178; margin:14px 0 7px; }
.sub { color:#587186; font-size:11pt; margin-bottom:13px; }
p { margin:0 0 10px; white-space:pre-line; }
table { width:100%; border-collapse:collapse; table-layout:fixed; font-size:9.2pt; line-height:1.32; margin:8px 0 12px; }
th { text-align:left; background:#e9f0f8; color:#204769; }
th,td { padding:8px 9px; border-bottom:1px solid #d9e3ed; vertical-align:top; overflow-wrap:anywhere; }
tr:nth-child(even) td { background:#f8fafc; }
td:first-child,th:first-child { width:27%; }
table.cols3 td:first-child,table.cols3 th:first-child { width:22%; }
.note { background:#f0f6f8; border-left:3px solid #3e8a9b; padding:9px 12px; margin:10px 0 13px; font-size:9.2pt; }
.write { background:#f5f7fc; border:1px dashed #aabed6; padding:11px 13px; margin:12px 0; font-size:9.5pt; color:#355576; }
.line { border-bottom:1px solid #d6e1ec; height:20px; }
ol { padding-left:21px; margin:8px 0 12px; }
li { margin:0 0 8px; }
figure { margin:10px 0 12px; }
figure img { display:block; width:100%; max-height:3.25in; object-fit:contain; border:1px solid #dce5ee; }
figcaption { font-size:8.5pt; color:#556f85; margin-top:7px; }
.figures { display:grid; grid-template-columns:1fr 1fr; gap:15px; }
.figures img { max-height:3.45in; }
.ref { font-size:9.3pt; line-height:1.4; margin-bottom:13px; }
.study { font-size:9.6pt; line-height:1.3; }
.study td,.study th { padding:6px 8px; font-size:8.8pt; }
.study li { margin-bottom:6px; }
.study .note { font-size:8.8pt; margin:8px 0 10px; }
.study h3 { margin:10px 0 6px; }
a { color:#225f96; overflow-wrap:anywhere; text-decoration:none; }
.appendix h2 { font-size:16pt; }
@media print { body { background:#fff; } .page { margin:0; } }
'''

def svg():
    parts=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 545" width="1100" height="545"><rect width="1100" height="545" fill="#fff"/><defs><marker id="arr" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M0 0L9 4.5L0 9" fill="none" stroke="#64819a" stroke-width="1.5"/></marker></defs>']
    def text(x,y,value,size=17,color='#244764',anchor='middle'):
        parts.append(f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-family="Arial" font-size="{size}" fill="{color}">{html.escape(value)}</text>')
    def box(x,y,w,title,sub,color='#edf3fc'):
        parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="68" rx="10" fill="{color}" stroke="#c9d9e6"/>');text(x+w/2,y+28,title,18);text(x+w/2,y+50,sub,14,'#60778c')
    def arrow(x,y,x2,y2): parts.append(f'<path d="M{x} {y} L{x2} {y2}" stroke="#64819a" stroke-width="2" marker-end="url(#arr)"/>')
    text(24,28,'ADMIN · PREPARE EVIDENCE',18,'#234d78','start')
    row=[(24,230,'Course material','actual source text'),(300,230,'Optional LLM drafting','passages + exact quotes'),(576,230,'Review and publish','drafts stay private'),(852,224,'MiniLM + Vectra','published vectors')]
    for i,(x,w,a,b) in enumerate(row):
        box(x,48,w,a,b)
        if i<3: arrow(x+w+5,82,row[i+1][0]-8,82)
    text(550,151,'Private Blob: knowledge + policy + model settings + vectors · temporary server files are working copies',15,'#60778c')
    text(24,197,'STUDENT · ASK AND REASON',18,'#23695e','start')
    row2=[(24,230,'Question + history','server-owned guidance'),(300,230,'Local rule gate','boundary / staff referral'),(576,230,'MiniLM retrieval','top 3; cosine ≥ 0.30'),(852,224,'Model classification','concept / hint / stop')]
    for i,(x,w,a,b) in enumerate(row2):
        box(x,217,w,a,b,'#edf7f3')
        if i<3: arrow(x+w+5,251,row2[i+1][0]-8,251)
    parts.append('<path d="M964 288V323H139V351" fill="none" stroke="#64819a" stroke-width="2" marker-end="url(#arr)"/>')
    row3=[(24,230,'Generate explanation','selected evidence only'),(300,230,'Validate citations','bounded format checks'),(576,230,'Model review','detect finished work'),(852,224,'Cited answer','otherwise withhold')]
    for i,(x,w,a,b) in enumerate(row3):
        box(x,358,w,a,b,'#f1f2fc')
        if i<3: arrow(x+w+5,392,row3[i+1][0]-8,392)
    text(550,466,'Classification, generation and review use the same selected OpenRouter model in separate calls.',17)
    text(550,494,'No qualifying evidence → abstain. Failed checks → withhold. These controls remain fallible.',16,'#60778c')
    text(550,523,'Pretrained models + retrieved context. No custom model training or fine-tuning.',16,'#60778c')
    parts.append('</svg>'); (ASSETS/'architecture.svg').write_text(''.join(parts),encoding='utf-8')

def block_html(b):
    e=html.escape; kind=b['type']
    if kind=='hero': return f'<h1>{e(b["text"])}</h1><div class="sub">{e(b["subtitle"])}</div>'
    if kind=='heading': return f'<h3>{e(b["text"])}</h3>'
    if kind=='p': return f'<p>{e(b["text"])}</p>'
    if kind=='note': return f'<div class="note">{e(b["text"])}</div>'
    if kind=='write': return '<div class="write"><b>YOUR WRITING</b><p>'+e(b['text'])+'</p>'+('<div class="line"></div>'*b['lines'])+'</div>'
    if kind=='steps': return '<ol>'+''.join('<li>'+e(x)+'</li>' for x in b['items'])+'</ol>'
    if kind=='table': return f'<table class="cols{len(b["headers"])}"><thead><tr>'+''.join('<th>'+e(x)+'</th>' for x in b['headers'])+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+e(str(x))+'</td>' for x in row)+'</tr>' for row in b['rows'])+'</tbody></table>'
    if kind=='figure': return f'<figure><img src="assets/{e(b["src"])}"><figcaption>{e(b["caption"])}</figcaption></figure>'
    if kind=='figures': return '<div class="figures">'+''.join(block_html({'type':'figure',**x}) for x in b['items'])+'</div>'
    if kind=='reference': return f'<p class="ref">{e(b["text"])}<br><a href="{e(b["url"])}">{e(b["url"])}</a></p>'
    raise ValueError(kind)

def build_html(data, stem):
    pages=[]
    for i,page in enumerate(data['pages'],1):
        appendix=page.get('appendix',False)
        label='REFERENCES / APPENDIX' if appendix else data.get('status_label','FINAL PREPARATION · WORKING MATERIAL')
        number=f'{i} / {data.get("body_pages",len(data["pages"]))}' if not appendix else 'Outside report body'
        footer=data.get('footer_text',f'Tensor Titans · {STAMP} · Student-authored submission required')
        pages.append(f'<section class="page {"appendix" if appendix else ""}"><div class="running"><b>COURSEMENTOR AI</b><span>{html.escape(label)}</span></div><main class="content"><h2>{html.escape(page["title"])}</h2>'+''.join(block_html(b) for b in page['blocks'])+f'</main><div class="footer"><span>{html.escape(footer)}</span><span>{number}</span></div></section>')
    body_class='study' if stem.endswith('Study_Kit') else ''
    (OUT/f'{stem}.html').write_text('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+html.escape(data['title'])+'</title><style>'+CSS+'</style></head><body class="'+body_class+'">'+''.join(pages)+'</body></html>',encoding='utf-8')

def build_docx(data,stem):
    from docx import Document
    from docx.shared import Inches,Pt,RGBColor
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    doc=Document();sec=doc.sections[0]
    sec.page_width=Inches(8.5);sec.page_height=Inches(11)
    sec.top_margin=sec.bottom_margin=Inches(.55);sec.left_margin=sec.right_margin=Inches(.6)
    sec.header_distance=sec.footer_distance=Inches(.25)
    normal=doc.styles['Normal'];normal.font.name='Arial';normal.font.size=Pt(9.5)
    normal.font.color.rgb=RGBColor.from_string('22364C');normal.paragraph_format.line_spacing=1.12;normal.paragraph_format.space_after=Pt(6)
    for name,size in [('Title',27),('Heading 1',15),('Heading 2',11.5)]:
        doc.styles[name].font.name='Arial';doc.styles[name].font.size=Pt(size);doc.styles[name].font.color.rgb=RGBColor.from_string('244B70')
    sec.header.paragraphs[0].text='COURSEMENTOR AI  /  '+data.get('status_label','FINAL PREPARATION WORKBOOK')
    foot=sec.footer.paragraphs[0];foot.text=data.get('footer_text','Tensor Titans · 1 Dec 2026 · Student-authored submission required')+'  |  '
    fld=OxmlElement('w:fldSimple');fld.set(qn('w:instr'),'PAGE');foot._p.append(fld)
    for part in [sec.header,sec.footer]:
        for r in part.paragraphs[0].runs:r.font.size=Pt(7.5)
    doc.core_properties.title='CourseMentor AI — '+data['title']
    doc.core_properties.author=TEAM
    doc.core_properties.comments=data.get('document_comments','AI-assisted framework and verified evidence. Not student-authored report prose. No external study results supplied.')
    def shade(cell,color):
        tag=OxmlElement('w:shd');tag.set(qn('w:fill'),color);cell._tc.get_or_add_tcPr().append(tag)
    def block(b):
        kind=b['type']
        if kind=='hero':doc.add_paragraph(b['text'],'Title');doc.add_paragraph(b['subtitle']);return
        if kind=='heading':doc.add_heading(b['text'],level=2);return
        if kind in ['p','note','write','reference']:
            text=b['text'] if kind!='write' else 'YOUR WRITING: '+b['text']
            if kind=='reference':text+='\n'+b['url']
            p=doc.add_paragraph(text)
            if kind in ['note','write']:
                sh=OxmlElement('w:shd');sh.set(qn('w:fill'),'F0F6F8');p._p.get_or_add_pPr().append(sh)
                for r in p.runs:r.font.size=Pt(9)
            if kind=='write':
                for _ in range(min(b['lines'],2)):doc.add_paragraph('[Your text]').paragraph_format.space_after=Pt(4)
            return
        if kind=='steps':
            for i,item in enumerate(b['items'],1):doc.add_paragraph(f'{i}. {item}')
            return
        if kind=='table':
            t=doc.add_table(rows=1,cols=len(b['headers']));t.style='Light Shading Accent 1';t.autofit=False
            widths=[1.75,5.55] if len(b['headers'])==2 else [1.45,2.9,2.95]
            for c,w in zip(t.columns,widths):c.width=Inches(w)
            for c,text in zip(t.rows[0].cells,b['headers']):c.text=text;shade(c,'E9F0F8')
            for row in b['rows']:
                for c,text in zip(t.add_row().cells,row):c.text=str(text)
            for row in t.rows:
                row._tr.get_or_add_trPr().append(OxmlElement('w:cantSplit'))
                for c,w in zip(row.cells,widths):
                    c.width=Inches(w)
                    for p in c.paragraphs:
                        p.paragraph_format.line_spacing=1.05;p.paragraph_format.space_after=Pt(4);p.paragraph_format.space_before=Pt(3)
                        for r in p.runs:r.font.size=Pt(8.7)
            doc.add_paragraph().paragraph_format.space_after=Pt(1);return
        if kind=='figure':
            src=b['src'].replace('.svg','.png');doc.add_picture(str(ASSETS/src),width=Inches(b.get('width',6.7)));doc.add_paragraph(b['caption'],'Caption');return
        if kind=='figures':
            t=doc.add_table(rows=1,cols=len(b['items']));t.autofit=False
            for c,item in zip(t.rows[0].cells,b['items']):
                c.width=Inches(3.6);c.paragraphs[0].add_run().add_picture(str(ASSETS/item['src']),width=Inches(3.4))
                p=c.add_paragraph(item['caption'],'Caption')
                for r in p.runs:r.font.size=Pt(8)
            return
        raise ValueError(kind)
    for i,page in enumerate(data['pages']):
        if i:doc.add_page_break()
        doc.add_heading(page['title'],level=1)
        for b in page['blocks']:block(b)
    doc.save(OUT/f'{stem}.docx')

def index():
    cards=[('Plain-language report draft — Word','CourseMentor_Final_Report_Draft.docx','Full AI-drafted prose, ready for your review and revision. Includes methods, screenshots, actual findings, limits, contributions and AI disclosure.'),
           ('Plain-language report draft — PDF','CourseMentor_Final_Report_Draft.pdf','7 body pages plus references. Uses only available evidence and states that the external app study is incomplete.'),
           ('Report workbook','CourseMentor_Final_Report_Workbook.docx','Original outline with verified facts, figures and writing prompts, if you prefer to start from a framework.'),
           ('Report PDF preview','CourseMentor_Final_Report_Workbook.pdf','8 planned body pages, references and disclosure appendix. A framework, not a submission-ready report.'),
           ('Five-minute video plan','CourseMentor_Five_Minute_Demo_Outline.pdf','Timed storyboard and speaking prompts. Prioritize the student experience.'),
           ('Silent demo visuals','CourseMentor_Demo_Visuals.webm','Exactly 5 minutes of actual browser footage and explanatory cards. Add your narration. One unrelated question remains pending; the outline identifies this limitation.'),
           ('User-study kit','CourseMentor_User_Study_Kit.pdf','Short voluntary study instructions, survey and scoring guidance.'),
           ('Measurement worksheet','study-results.template.csv','Header-only data template. No participants or results invented.'),
           ('Architecture figure','assets/architecture.svg','Editable vector diagram of the actual admin and student pipelines.')]
    page='<!doctype html><html lang="en"><meta charset="utf-8"><title>CourseMentor final preparation</title><style>body{font:17px/1.6 system-ui;background:#edf2f8;color:#213850;max-width:1080px;margin:50px auto;padding:25px}h1{font:48px Georgia;color:#193d60}main{display:grid;grid-template-columns:1fr 1fr;gap:18px}article{padding:25px;border:1px solid #d3dfec;background:white;border-radius:14px}a{color:#245c9c}aside{padding:20px;background:#fff6dd;border-left:4px solid #c99938;margin:25px 0}h2{margin:0;font-size:23px}p{margin:8px 0}.done{color:#287361} @media(max-width:700px){main{grid-template-columns:1fr}}</style><h1>Bring CourseMentor to a close.</h1><p>Tensor Titans · '+TEAM+' · Prepared '+STAMP+'</p><p class="done">Working deployment and code are available. Early needs research: 1 student + 1 CA. External app users so far: 0.</p><aside><b>New:</b> a complete plain-language working draft is available below. Review and revise it, keep the AI disclosure accurate, add any real app-study evidence, and record your demo narration. Existing interview summaries support motivation; they are not app-test results. Submission is due December 4.</aside><main>'
    for title,url,desc in cards:page+=f'<article><h2><a href="{url}">{title}</a></h2><p>{desc}</p></article>'
    page+='</main><h2 style="margin-top:30px">A bounded completion plan</h2><p>Dec 1: review facts and contact a few volunteers. Dec 2: run short sessions and write from actual observations. Dec 3: finish your report, add narration and check mentor repository access. Dec 4: verify exported files and submit.</p><p><a href="'+STUDENT+'">Student demo</a> · <a href="'+REPO+'">Private repository and run instructions</a></p><p>Do not show credentials or .dev.vars in recordings. The package contains no access keys.</p></html>'
    (OUT/'START_HERE.html').write_text(page,encoding='utf-8')

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--docx',action='store_true');parser.add_argument('--draft-only',action='store_true');args=parser.parse_args()
    ASSETS.mkdir(parents=True,exist_ok=True)
    if not args.docx:
        for source,target in [('vercel-student.png','student-live.png'),('vercel-admin.png','admin-live.png'),('vercel-student-mobile.png','student-mobile.png')]:
            capture=ROOT/'outputs'/source
            if capture.exists():shutil.copy2(capture,ASSETS/target)
            elif not (ASSETS/target).exists():raise FileNotFoundError(f'Missing actual screenshot: {target}')
        svg();index()
    documents=[(REPORT,'CourseMentor_Final_Report_Workbook'),(DEMO,'CourseMentor_Five_Minute_Demo_Outline')]
    study=OUT/'study-plan.json'
    if study.exists():documents.append((json.loads(study.read_text(encoding='utf-8')),'CourseMentor_User_Study_Kit'))
    draft=OUT/'final-report-draft.json'
    if draft.exists():
        data=json.loads(draft.read_text(encoding='utf-8'))
        data['pages'][-1]['blocks']=[{'type':'reference','text':f'{number} {citation}','url':url} for number,citation,url in REFERENCES]
        documents.append((data,'CourseMentor_Final_Report_Draft'))
    if args.draft_only:documents=[item for item in documents if item[1]=='CourseMentor_Final_Report_Draft']
    for data,stem in documents:
        if args.docx:build_docx(data,stem)
        else:build_html(data,stem)
    print(json.dumps({'documents':[{'name':stem,'body_pages':data.get('body_pages',len(data['pages'])),'total_sections':len(data['pages'])} for data,stem in documents],'external_app_users':0}))

if __name__=='__main__':main()
