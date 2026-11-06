# AI Sales & Service Desk

A working prototype of a desk for sales and service teams with an AI built in. Customers write in with questions that the manuals and FAQ already answer, and with requests for quotes. The AI finds the passages that matter, drafts a cited reply, lets the agent open any source document in full, and stops for human approval before anything is sent. The same workflow handles a service question and a sales enquiry.

**Live demo:** https://rolandberger.o1f.com

The company is **De'Longhi (Demo)**: a fictional sales and service organisation for De'Longhi bean-to-cup coffee machines. It stands in for the client in the brief, and it sells one product family, like a real company would. The product knowledge is **real**: the official, public manuals of three models. Everything else (policies, prices, FAQ, tickets, proposals) is synthetic, written for this demo. None of it is an official De'Longhi document. This is an independent prototype, not affiliated with De'Longhi or with Roland Berger.

| Model | Real public document |
|---|---|
| De'Longhi Magnifica S ECAM22.110 (entry) | Instructions for use, product fiche |
| De'Longhi Dinamica ECAM350.25 (mid-range) | Instructions for use, English section |
| De'Longhi Eletta Explore ECAM45X (premium, milk carafes) | Instructions for use, including alarm messages, FAQ and technical data |
| All models | The manufacturer's safety warnings for coffee machines |

The manuals are downloaded from the manufacturers by script and indexed. They are not stored in this repository.

## How to use it

Open a ticket on the left. Three things happen on one screen.

| Where | What it does |
|---|---|
| **Inbox** (left) | Twelve mock customer emails, ten for service and two for sales. Most ask something the manual answers. |
| **Knowledge base** (right) | **For this ticket** shows the passages that match the email, with the matching words marked. It uses search only, so it spends no AI credit. Ask it anything below, or pick one of the questions suggested for the open ticket. Answers cite their sources, and **Use in reply** copies one into the reply box. **All documents** is the library: filter it, group it by product, and open any document. A passage or a cited source opens the whole document at the right section |
| **Resolve with AI** (centre) | Runs the case workflow with every step visible, then stops at **Your approval is needed**. You can edit the draft, approve it or reject it. Approving sends the reply into the ticket (simulated) |

Good tickets to try:
- **Descale light flashing**, **coffee not hot** and **machine asks for another rinse after descaling**: how-to questions, answered with the manual's own steps and warnings.
- **Eletta Explore milk froth with large bubbles**, in German: answered from the English manual.
- **Burning smell from the power cord**: a fixed safety rule replaces the AI.
- **Cracked infuser at 30 months**: the warranty has expired.
- **Grinder fault in an office kitchen**: commercial use is excluded by a fixed rule, following the manufacturer's household-only statement.
- **Quote for 12 coffee machines for a furniture store**: a sales enquiry. The AI drafts a quote from the price list and flags the 15% discount request, which only sales management may approve.
- **120 coffee machines for hotel rooms**: household machines for commercial use, so the AI declines.
- **The email with hidden instructions**: they are ignored and flagged.

### The documents

| Kind | Documents |
|---|---|
| Real manufacturer documents | The five public documents above. A citation names the section and its pages, so a customer can find it in their own copy |
| Company-wide, synthetic | Customer FAQ, range guide, warranty policy, terms of sale and returns, price list with spare parts, care plans, service procedures, sales playbook, reference proposals, reply templates |
| Service team only, synthetic | Safety escalation matrix, goodwill limits, two sets of resolved tickets (guided fixes, and repairs and escalations) |
| Sales team only, synthetic | Discount and price floor policy, dealer rebates |

The desk runs as the service role. The two sales-only documents are not listed, cannot be opened and are never searched, and the library shows only how many are hidden. The workflow also leaves out the confidential ones by name.

## How it works

```mermaid
flowchart LR
  U[Service agent] --> W[Worker<br/>API + web app]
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
| Screen for safety | **Fixed rule** | Reads the raw email, so a model error or injection can't switch it off. Covers fire, shock, a damaged cord, injury, a burst part, a scald and water at the plug |
| Check warranty | **Fixed rule** | A financial and legal decision. Commercial use and third-party repairs are excluded. Drops, frost, descalers other than De'Longhi's and wear parts such as filters and seals go to a human. Skipped for sales |
| Search documents | Search | As the service role, with confidential policies removed. The warranty exclusions or the household-use rule are pinned into the evidence when the email touches them |
| Assess the evidence | AI model | Can search again with a better query, at most twice. This is the one model-driven loop |
| Recommend a resolution | AI model | Service: guided fix (a how-to answer from the manual), spare part, repair or clarify. Sales: send a quote, clarify or decline. Safety cases skip this step entirely |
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
| Real PDFs are split into page-based sections | Each manual has its own layout, so a section is named after the PDF outline or a heading on its pages, always with its page range. Citations point to pages the customer can look up |
| Search hits expand to the whole section | Procedures span several chunks. Without this, the model got steps 8 to 18 of a procedure and no sign that steps 1 to 7 existed |
| D1 as the source of truth for text and access | Vectorize stores only vectors and filter fields. Reading content always passes a role check, even if a search index is wrong |
| LangGraph with a custom D1 checkpointer | Workers keep no state between requests, and LangGraph ships no D1 saver, so `src/worker/agent/d1-saver.ts` provides one |

Cloudflare hosts this prototype because it is quick and low-cost. It is not the proposed production platform. On a hyperscaler the same design maps to that provider's managed search, database and model services. The swap points are the LLM provider (`src/worker/llm/provider.ts`) and the retriever (`src/worker/retrieval/hybrid.ts`), which is a standard LangChain retriever.

## API

| Route | Used for |
|---|---|
| `GET /api/documents` | The library: documents this role may open, and how many are restricted |
| `GET /api/documents/:id` | One whole document as Markdown. 404 if the role may not see it |
| `POST /api/search` | Passages relevant to a ticket. No model call |
| `POST /api/ask` | A cited answer to a question |
| `POST /api/feedback` | A thumbs up or down for an answer or a workflow draft, stored against its trace |
| `GET /api/telemetry` | Totals, prompt versions, workflow outcomes and the latest redacted events, for the statistics window |
| `POST /api/cases`, `/api/cases/:id/step`, `/api/cases/:id/decision` | The workflow: start, run one step, approve or reject |

## Run it yourself

You need Node.js, pnpm, [uv](https://docs.astral.sh/uv/) (it reads the PDFs), a Cloudflare account with Workers, D1, Vectorize and Workers AI, and an Anthropic API key. The key is billed as API credit. A claude.ai or Claude Code subscription cannot be used.

1. `pnpm install`
2. Create the resources, then put the new D1 `database_id` into `wrangler.jsonc`. The Vectorize index must exist, and have the `visibility` filter set up, before anything is indexed:
   ```
   wrangler d1 create sales-service-copilot
   wrangler vectorize create sales-service-copilot --dimensions=1024 --metric=cosine
   wrangler vectorize create-metadata-index sales-service-copilot --propertyName=visibility --type=string
   wrangler d1 migrations apply sales-service-copilot --remote
   ```
   The `bge-m3` embeddings have 1024 dimensions.
3. `cp .dev.vars.example .dev.vars` and fill in `ANTHROPIC_API_KEY` and `TELEMETRY_SALT`.
4. Build the documents: `pnpm corpus:fetch`, then `pnpm corpus:build`.
5. Start the app with `pnpm dev`. In a second terminal, run `pnpm corpus:ingest` to index the documents. Then open http://127.0.0.1:8787.
6. To deploy, remove or change the `routes` entry in `wrangler.jsonc` (it is the author's domain), set the secrets with `wrangler secret put ANTHROPIC_API_KEY` and `wrangler secret put TELEMETRY_SALT`, and run `pnpm ship`.

`AUTH_MODE=dev` has no login. Everyone is one anonymous user, so the daily caps are the only protection: `DAILY_REQUEST_CAP` (600 model calls a day in total) and `USER_DAILY_CAP` (100), both in `wrangler.jsonc`. Set `AUTH_MODE=access` with `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` to require a Cloudflare Access login, and set a spend limit in the Anthropic console either way.

## Using your own data

The documents are the data. To switch the whole set:

1. **Real PDFs:** list them in `corpus/public/sources.json` with a title, product line, summary, page ranges and a heading style (`plain`, `numbered`, `caps` or `sections`), then run `pnpm corpus:fetch`. They are downloaded and parsed with the PDF outline when there is one.
2. **Synthetic documents:** put Markdown files in `corpus/synthetic/`. Each starts with front matter: `id` (the file name), `title`, `doc_type`, `visibility` (`all`, `sales` or `service`), `version`, `product_line` and `summary`. Sections are `##` headings, and they are what citations and the reader's contents list use.
3. `pnpm corpus:build` writes `corpus/build/corpus.json` and checks the front matter. `pnpm test` checks that the documents are consistent with the evaluation set.
4. Apply the migrations (`wrangler d1 migrations apply`), start the Worker with `ALLOW_INGEST=true`, and run `pnpm corpus:ingest`.

Some behaviour belongs to a domain, so it must change with the data. All of it is in these places:
- `src/shared/rules.ts`: safety triggers, warranty exclusions, the products in scope, and the phrases pinned into the evidence.
- `src/worker/prompts.ts`: the wording that names the company and its products.
- `src/web/tickets.ts`: the mock inbox and the example questions. `src/web/labels.ts` sets the order of product groups in the library.
- `eval/golden.json`: the questions, expected facts and workflow cases.

## Evidence

Run with `pnpm eval --judge`. The set has 42 questions and 12 workflow cases. They cover facts from each of the three manuals, policy, sales questions, household-only limits, access control, languages, questions that should be declined, and injection. Unit tests: `pnpm test`. They include a check that every fact the evaluation set expects is in the document it names. That check reads the real manuals once `pnpm corpus:build` has run.

The evaluation has not been run against these documents yet, because that needs the corpus ingested into the deployed index and spends model credit. The numbers in [eval/results/latest.md](eval/results/latest.md) are from an earlier data set.

This is a small regression set. It is not a statistical estimate of production quality.

## Against the brief

| The brief asks for | Where it is |
|---|---|
| Questions over product and service documents, with citations | Knowledge base: **Ask**, with numbered sources that open the document |
| A sales or customer-service response draft | The workflow's reply, for both service cases and sales enquiries |
| One agentic workflow with visible steps and a human checkpoint | **Resolve with AI**, which always stops at the approval |
| Telemetry without sensitive data | Prompts, answers, retrieved sources, user feedback, workflow steps and errors are stored redacted, with users as a salted hash. The chart icon in the top bar shows them |
| Access control and confidentiality | The demo is open, with one fixed service role and daily request caps. `AUTH_MODE=access` switches on Cloudflare Access login for a real rollout. Role filter on every search and read, confidential documents excluded from drafts, raw emails deleted at close |

**Statistics:** the small chart icon in the top bar opens usage and quality numbers: questions answered, how often the AI declined to guess, answer time, thumbs up and down, workflow cases and how many drafts were approved, errors, model calls against the daily cap, tokens and estimated cost, prompt versions in use, and the latest events with their redacted prompt, response and retrieved sources.

**Feedback:** every answer and every workflow draft has a thumbs up and down.
