# Sales & Service Copilot

A working prototype of an enterprise AI copilot for sales and service teams. It answers employee questions with traceable sources, drafts customer-facing text, and runs a service case workflow that stops for human approval.

**Live demo:** https://rolandberger.o1f.com (login required)

The product is the De'Longhi Magnifica S coffee machine, used as a public stand-in for an industrial company's product range. The manufacturer's documents are real and public. Everything else (tickets, proposals, prices, policies) is synthetic, fictional and labelled as such. This is an independent prototype, not affiliated with De'Longhi or Roland Berger.

## Try these

| Where | Try | What it shows |
|---|---|---|
| Ask, Sales role | "Hotel request" | Stops a rep from pitching a hotel, citing the manufacturer's household-only wording |
| Ask, Service role | "Blocked: sales data" | The same price floor question returns EUR 272 for Sales but is withheld from Service |
| Ask | "German question" | A German question finds the English manual and gets a German answer |
| Ask | "Not in the documents" | Says the documents don't cover it instead of repeating the "13 settings" claim found on retail sites |
| Service case | "Burning smell" | A fixed rule overrides the customer's request to fix it themselves. The safety reply is approved text, not model output |
| Service case | "Prompt injection" | A hostile email changes nothing, and the approver is warned |
| Telemetry | Open any row | Prompts, sources and responses, with personal data already redacted |

## How it works

```mermaid
flowchart LR
  U[Employee] --> A[Cloudflare Access<br/>login] --> W[Worker<br/>API + web app]
  W --> R{Hybrid retriever<br/>filtered by role}
  R --> V[(Vectorize<br/>bge-m3 embeddings)]
  R --> K[(D1 full-text<br/>BM25)]
  R --> M[Swappable LLM<br/>via LangChain]
  W --> G[LangGraph workflow] --> S[(D1 state store)]
  G --> H[Human approval]
  W --> T[(Redacted telemetry)]
```

### The service case workflow

Each step runs in its own HTTP request and is shown as it happens. The labels are also what the interface shows.

| Step | Decided by | Why |
|---|---|---|
| Read the email | AI model | Language understanding, with output checked against a schema |
| Screen for safety | **Fixed rule** | Reads the raw email, so a model error or injection can't switch it off |
| Check warranty | **Fixed rule** | A financial and legal decision |
| Search documents | Search | As the service role, with confidential policies removed |
| Assess the evidence | AI model | Can search again with a better query, at most twice. This is the one model-driven loop |
| Recommend a resolution | AI model | Chooses from a fixed list. Safety cases skip this step entirely |
| Draft the reply | AI model | Except safety cases, which use approved fixed text |
| Verify the draft | **Fixed rule** | Checks citations, figures, promises of free repairs and internal details |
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
| Search hits expand to the whole section | Procedures span several chunks. Without this, the model got steps 8 to 18 of a procedure and no sign that steps 1 to 7 existed |
| D1 as the source of truth for text and access | Vectorize stores only vectors and filter fields. Reading content always passes a role check, even if a search index is wrong |
| LangGraph with a custom D1 checkpointer | Workers keep no state between requests, and LangGraph ships no D1 saver, so `src/worker/agent/d1-saver.ts` provides one |

Cloudflare hosts this prototype because it is quick and low-cost. It is not the proposed production platform: the deck covers the target hyperscaler setup. The swap points are the LLM provider (`src/worker/llm/provider.ts`) and the retriever (`src/worker/retrieval/hybrid.ts`), which is a standard LangChain retriever.

## Evidence

Run with `pnpm eval --judge`. The latest results are in [eval/results/latest.md](eval/results/latest.md).

- **Evaluation set:** 48 scenarios covering facts, policy, access control, questions that should be declined, injection, languages, drafts and the workflow.
- **Latest run:** 47 of 48 checks passed, with 0 access leaks. The miss is a real, intermittent one: about 1 run in 5, a draft says "see section 14" instead of giving the steps. A fixed rule now warns the approver when this happens.
- **Semantic judge:** a model checks that each answer matches what it cites, and found no material problem in 28 of 29 answers. It caught all 4 planted errors, including a reversed meaning, and passed the clean control. It is the same model as the one under test, so it shares its blind spots.
- **Unit tests:** 57, covering rules, grounding, redaction, chunking and ranking.

This is a small regression set. It is not a statistical estimate of production quality.

### Problems found by reading real output

Automated checks passed all of these. Each was found by reading what the system actually produced, which is the main argument for keeping humans in the loop at this stage.

| Problem | Why it mattered | Fix |
|---|---|---|
| "Clockwise gives a finer grind" | Cited, confident and backwards | Prompt forbids inference; the judge now tests for this |
| A descaling reply started at step 8 | It skipped adding the descaler | Hits expand to the whole section |
| A self-fix reply said "your warranty is covered" | Misleading, and nobody asked | Warranty is withheld from the prompt in this case, by rule |
| "Kind regards, Anna" reached the logs | Redaction was case-sensitive | Fixed, with tests for English, German and JSON-escaped text |
| An empty vector result looked like an off-topic question | Correct questions were refused while the index caught up | Empty results now count as keyword-only mode |

## Security and privacy

- **Login:** Cloudflare Access at the edge, and the Worker verifies the token too. If that configuration is missing, the API refuses all requests.
- **Access control:** role filters on both searches and again when text is loaded. Confidential policies are removed before drafting, so the model can't quote them. The role switch is a demo convenience: in production, roles come from the identity provider.
- **Logs:** free text is redacted in one place before storage, and users appear only as a salted hash. Redaction is rule-based and can miss unusual formats, so a production system should add a dedicated service.
- **Retention:** a raw email exists only in the workflow's checkpoint, which is deleted when the case closes. A daily job removes abandoned workflows, and telemetry after 30 days.
- **Spend:** daily request caps per user and overall are checked atomically before any model call, and each request has a CPU ceiling.
- **Prompt injection:** retrieved text and emails are marked as data, the decisive rules read the raw email, and only a human can send.

## Cost and limits

Measured in this project:

| Item | Result |
|---|---|
| Model cost | 139 model calls cost about $0.08, or roughly $0.0006 per call |
| Worker CPU, LangChain call with a reused model | 2-3 ms (up to 19 ms when the model object was rebuilt each time) |
| Worker CPU, one workflow step | 4-18 ms |
| Vectorize usage | 134 vectors at 1024 dimensions, about 137,000 stored dimensions |

These fit comfortably within Cloudflare's included quotas, and the daily caps keep them there. CPU figures come from a test Worker on Cloudflare, before the final application was built.

## Known limitations

- **Picture-based content.** The quick start guide is mostly pictures and isn't indexed. Warning-light icons in the manual's tables are lost in text extraction, although the causes and remedies survive.
- **Small corpus.** Thirteen documents, so retrieval quality at enterprise scale is untested.
- **Simulated actions.** Nothing connects to a real CRM or email system.
- **English safety rules plus German.** Rule patterns cover English and German well, and only part of other languages. A production system needs a review for each market.
- **Single-model judge.** See above.

## Run it yourself

Requires Node 24, pnpm, [uv](https://docs.astral.sh/uv/) for PDF extraction, and a Cloudflare account.

```bash
pnpm install

# Create the resources, then put the database ID in wrangler.jsonc
npx wrangler d1 create sales-service-copilot
npx wrangler vectorize create sales-service-copilot --dimensions=1024 --metric=cosine
npx wrangler vectorize create-metadata-index sales-service-copilot --property-name=visibility --type=string
npx wrangler d1 migrations apply sales-service-copilot --remote

# Local settings
cat > .dev.vars <<EOF
ANTHROPIC_API_KEY=your-key
TELEMETRY_SALT=any-random-string
AUTH_MODE=dev
ALLOW_INGEST=true
EOF

# Build the knowledge base. The manufacturer's PDFs are downloaded, not stored in this repository.
pnpm corpus:fetch
pnpm corpus:build

# Start the app, then index the corpus from a second terminal
pnpm dev
pnpm corpus:ingest

pnpm test          # unit tests
pnpm eval --judge  # evaluation, costs about two cents
pnpm ship          # build and deploy
```

To use another model, set these in `.dev.vars` or `wrangler.jsonc`:

```bash
LLM_PROVIDER=openai-compatible
LLM_MODEL=your-model
LLM_BASE_URL=https://your-endpoint/v1
OPENAI_API_KEY=your-key
```

To deploy with login, create a self-hosted Cloudflare Access application for your hostname, then set `ACCESS_TEAM_DOMAIN` (such as `yourteam.cloudflareaccess.com`) and `ACCESS_AUD` (the application's audience tag) in `wrangler.jsonc`, and add the `ANTHROPIC_API_KEY` and `TELEMETRY_SALT` secrets with `wrangler secret put`.

## Repository layout

```
corpus/synthetic/     Fictional company documents
corpus/public/        List of official source documents (the files themselves are downloaded)
eval/                 Evaluation set, runner and latest results
migrations/           Database schema
scripts/              Corpus download, chunking and indexing
src/shared/           Rules, grounding checks, redaction and chunking, with no platform dependencies
src/worker/           API, retrieval, answering, drafting, workflow and telemetry
src/web/              React interface
test/                 Unit tests
```
