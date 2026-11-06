# AI Sales & Service Desk

A working prototype of a desk for sales and service teams with an AI built in. It finds the company documents that matter for each customer email, answers questions with traceable sources, lets you open any document in full, and runs a case workflow that stops for human approval. The same workflow handles a service fault and a sales enquiry.

**Live demo:** https://rolandberger.o1f.com (login required)

The company is **Norvane Industrial Group**, a fictional European maker of pumps, compressors, drives and valves, standing in for the industrial-products client in the brief. All 30 documents are synthetic and labelled as such: data sheets, manuals, service bulletins, price lists, policies, past proposals, resolved tickets and customer correspondence. They contain no real company, customer or personal data. This is an independent prototype, not affiliated with Roland Berger.

## How to use it

Open a ticket on the left. Three things happen on one screen.

| Where | What it does |
|---|---|
| **Inbox** (left) | Ten mock customer emails, seven for service and three for sales. Each one shows a different behaviour, with a short "Demo:" note above the message |
| **Knowledge base** (right) | **For this ticket** shows the passages that match the email, with the matching words marked. It uses search only, so it spends no AI credit. Ask it anything below. Answers cite their sources, and **Use in reply** copies one into the reply box. **All documents** is the library: filter it, group it by product line, and open any document. A passage or a cited source opens the whole document at the right section |
| **Resolve with AI** (centre) | Runs the case workflow with every step visible, then stops at **Your approval is needed**. You can edit the draft, approve it or reject it. Approving sends the reply into the ticket (simulated) |

Good tickets to try:
- **Burning smell at a compressor**: a fixed safety rule replaces the AI.
- **Seal leaking at 11 months**: a wear part, so the AI cannot decide the warranty and asks you to.
- **ND-300 drive at 30 months**: warranty expired, but the fix is still in the manual.
- **German pump vibration**: answered from English documents.
- **Our own third-party seal**: excluded from the warranty by a fixed rule.
- **Quote for 4 booster pumps**: a sales enquiry. The AI drafts a quote from the price list and flags the 15% discount request, which only sales management may approve.
- **Mine dewatering with sand and ATEX zone 1**: outside what the range is designed for, so the AI declines.
- **The actuator email with hidden instructions**: they are ignored and flagged.

### The documents

| Product line | Documents |
|---|---|
| Pumps (NP) | Data sheet, installation and maintenance manual |
| Compressors (NC) | Data sheet, operation and maintenance manual with alarm codes |
| Drives (ND) | Data sheet, commissioning and fault guide |
| Valves and actuators (NV) | Data sheet, installation and maintenance manual |
| Company-wide | General safety instructions, service bulletins, equipment and spare parts price lists, warranty policy, terms of sale, service agreements, service procedures, sizing guide, sales playbook, reference proposals, case studies, reply templates |
| Service team only | Safety escalation matrix, goodwill limits, two resolved ticket sets, customer correspondence archive, technician FAQ |
| Sales team only | Discount and margin policy, competitor battlecards, export compliance guideline |

The desk runs as the service role. The three sales-only documents are not listed, cannot be opened and are never searched, and the library shows only how many are hidden. The workflow also leaves out the confidential ones by name.

## How it works

```mermaid
flowchart LR
  U[Service agent] --> A[Cloudflare Access<br/>login] --> W[Worker<br/>API + web app]
  W --> R{Hybrid retriever<br/>filtered by role}
  R --> V[(Vectorize<br/>bge-m3 embeddings)]
  R --> K[(D1 full-text<br/>BM25)]
  R --> M[Swappable LLM<br/>via LangChain]
  W --> G[LangGraph workflow] --> S[(D1 state store)]
  G --> H[Human approval]
  W --> T[(Redacted telemetry)]
```

### The case workflow

Each step runs in its own HTTP request and is shown as it happens. The labels are also what the interface shows. The first step decides whether the email is a **service case** or a **sales enquiry**, and the later steps adapt.

| Step | Decided by | Why |
|---|---|---|
| Read the email | AI model | Language understanding and the service or sales split, with output checked against a schema |
| Screen for safety | **Fixed rule** | Reads the raw email, so a model error or injection can't switch it off. Covers fire, shock, injury, burst pressure parts, hazardous leaks and liquid in electrics |
| Check warranty | **Fixed rule** | A financial and legal decision. Third-party repairs are excluded. Dry running, unsuitable media, hazardous areas and wear parts go to a human. Skipped for sales |
| Search documents | Search | As the service role, with confidential policies removed. The warranty exclusions or the range limits are pinned into the evidence when the email touches them |
| Assess the evidence | AI model | Can search again with a better query, at most twice. This is the one model-driven loop |
| Recommend a resolution | AI model | Service: guided fix, spare part, field service or clarify. Sales: send a quote, clarify or decline. Safety cases skip this step entirely |
| Draft the reply | AI model | Except safety cases, which use approved fixed text. A quote uses list prices and the published volume discount only |
| Verify the draft | **Fixed rule** | Checks citations, figures, promises of free repairs, extra discounts and internal details |
| Approve | **Human** | The only way to send anything |
| Send and close | Action | Simulated. Deletes the raw email and keeps a redacted record |

The model has no tools. A malicious email can at worst produce a bad draft, which a person then sees with a warning.

## Choices and why

| Choice | Why |
|---|---|
| LangChain with a provider setting | Change `LLM_PROVIDER` and `LLM_MODEL` to swap the model with no code change. Tested with an OpenAI-compatible stub, which proves the plumbing but not another model's quality |
| Claude Haiku 5.5 at low or medium effort | Fast and cheap enough for the job. The effort type in code allows nothing higher |
| Hybrid search (Vectorize + D1 full-text) | Vectors handle paraphrases and other languages. Keywords handle exact terms such as model numbers |
| `bge-m3` embeddings | Multilingual, which suits a European company, and low-cost on Workers AI |
| Documents are stored whole, as Markdown, next to their chunks | Search finds passages, but a person also needs the full document. Reading either passes the same role check, and a document you may not see answers 404, like one that does not exist |
| Search hits expand to the whole section | Procedures span several chunks. Without this, the model got steps 8 to 18 of a procedure and no sign that steps 1 to 7 existed |
| D1 as the source of truth for text and access | Vectorize stores only vectors and filter fields. Reading content always passes a role check, even if a search index is wrong |
| LangGraph with a custom D1 checkpointer | Workers keep no state between requests, and LangGraph ships no D1 saver, so `src/worker/agent/d1-saver.ts` provides one |

Cloudflare hosts this prototype because it is quick and low-cost. It is not the proposed production platform: the deck covers the target hyperscaler setup. The swap points are the LLM provider (`src/worker/llm/provider.ts`) and the retriever (`src/worker/retrieval/hybrid.ts`), which is a standard LangChain retriever.

## API

| Route | Used for |
|---|---|
| `GET /api/documents` | The library: documents this role may open, and how many are restricted |
| `GET /api/documents/:id` | One whole document as Markdown. 404 if the role may not see it |
| `POST /api/search` | Passages relevant to a ticket. No model call |
| `POST /api/ask` | A cited answer to a question |
| `POST /api/cases`, `/api/cases/:id/step`, `/api/cases/:id/decision` | The workflow: start, run one step, approve or reject |

## Using your own data

The documents are the data. To switch the whole set:

1. Replace the Markdown files in `corpus/synthetic/`. Each starts with front matter: `id` (the file name), `title`, `doc_type`, `visibility` (`all`, `sales` or `service`), `version`, `product_line` and `summary`. Sections are `##` headings, and they are what citations and the reader's contents list use.
2. For real PDFs, list them in `corpus/public/sources.json` and run `pnpm corpus:fetch`. They are downloaded, split into sections and indexed, and not redistributed.
3. `pnpm corpus:build` writes `corpus/build/corpus.json` and checks the front matter. `pnpm test` checks that the documents are consistent with the evaluation set.
4. Apply the migrations (`wrangler d1 migrations apply`), start the Worker with `ALLOW_INGEST=true`, and run `pnpm corpus:ingest`.

Some behaviour belongs to a domain, so it must change with the data. All of it is in these places:
- `src/shared/rules.ts`: safety triggers, warranty exclusions, the model names in scope, and the phrases pinned into the evidence.
- `src/worker/prompts.ts`: the wording that names the company and its products.
- `src/web/tickets.ts`: the mock inbox and the example questions.
- `eval/golden.json`: the questions, expected facts and workflow cases.

## Evidence

Run with `pnpm eval --judge`. The set covers facts, policy, sales questions, access control, duties the range does not cover, questions that should be declined, injection, languages and eleven workflow cases. Unit tests: `pnpm test`. They include a check that every fact the evaluation set expects is actually in the document it names.

The evaluation has not been run against the Norvane data yet, because that needs the corpus ingested into the deployed index and spends model credit. The numbers in [eval/results/latest.md](eval/results/latest.md) are from the earlier coffee machine data set.

This is a small regression set. It is not a statistical estimate of production quality.

## Against the brief

| The brief asks for | Where it is |
|---|---|
| Questions over product and service documents, with citations | Knowledge base: **Ask**, with numbered sources that open the document |
| A sales or customer-service response draft | The workflow's reply, for both service cases and sales enquiries |
| One agentic workflow with visible steps and a human checkpoint | **Resolve with AI**, which always stops at the approval |
| Telemetry without sensitive data | Prompts, answers, retrieved sources, workflow steps and errors are stored redacted, with users as a salted hash |
| Access control and confidentiality | Role filter on every search and read, confidential documents excluded from drafts, raw emails deleted at close |

Not in the interface: a thumbs up or down on an answer. The feedback table exists in the schema, but the route and buttons were removed in the helpdesk rebuild.
