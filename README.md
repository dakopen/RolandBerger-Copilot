# AI Service Desk

A working prototype of a helpdesk with an AI built in. It finds the company documents that matter for each ticket, answers questions with traceable sources, and runs a service case workflow that stops for human approval.

**Live demo:** https://rolandberger.o1f.com (login required)

The product is the De'Longhi Magnifica S coffee machine, used as a public stand-in for an industrial company's product range. The manufacturer's documents are real and public. Everything else (tickets, proposals, prices, policies) is synthetic, fictional and labelled as such. This is an independent prototype, not affiliated with De'Longhi or Roland Berger.

## How to use it

Open a ticket on the left. Three things happen on one screen.

| Where | What it does |
|---|---|
| **Inbox** (left) | Mock customer tickets. Each one shows a different behaviour, with a short "Demo:" note above the message |
| **Knowledge base** (right) | Opens with the passages from manuals, policies and past tickets that match the ticket, with the matching words marked. It uses search only, so it spends no AI credit. Ask it anything below. Answers cite their sources, and **Use in reply** copies one into the reply box |
| **Resolve with AI** (centre) | Runs the service case workflow with every step visible, then stops at **Your approval is needed**. You can edit the draft, approve it or reject it. Approving sends the reply into the ticket (simulated) |

Good tickets to try: the burning smell (a fixed safety rule replaces the AI), the 30-month-old machine (warranty expired), the German ticket (answered from English documents), and "Weak coffee" (the email hides instructions for the AI, which are ignored and flagged).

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

## API

| Route | Used for |
|---|---|
| `POST /api/search` | Passages relevant to a ticket. No model call |
| `POST /api/ask` | A cited answer to a question |
| `POST /api/cases`, `/api/cases/:id/step`, `/api/cases/:id/decision` | The workflow: start, run one step, approve or reject |

## Evidence

Run with `pnpm eval --judge`. The set covers facts, policy, access control, questions that should be declined, injection, languages and the workflow. The helpdesk runs as the service role only, so the sales-only questions were removed from the set. The numbers in [eval/results/latest.md](eval/results/latest.md) come from the earlier, larger set and have not been re-run since this change. Unit tests: `pnpm test`.

This is a small regression set. It is not a statistical estimate of production quality.
