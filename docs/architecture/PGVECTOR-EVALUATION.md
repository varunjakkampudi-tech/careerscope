# pgvector evaluation (Stage 7.13)

Status: **evaluated, adoption deferred.** No extension, embedding column or
index exists in the schema today; `pgvector` appears only as a skill
vocabulary alias. This record is the evaluation and the decision; it is not
an adoption claim.

## Question

Should semantic retrieval (embeddings stored in PostgreSQL via `pgvector`)
supplement or replace the deterministic matcher in `packages/matching`?

## Current baseline

Matching is deterministic and explainable: nine scored dimensions with
per-dimension evidence shown to the candidate, hard-eligibility advice kept
visible, unknown data scored neutrally and labelled unknown. Every score can
be recomputed from stored inputs (`matchingInput`), which is what makes the
transparency UI and resume recomputation trustworthy. Corpus size is one
candidate's own collected results (at most 100 jobs per run), not a shared
index.

## Findings

- **No retrieval problem exists yet.** Ranking happens over at most 100
  already-collected jobs per run. Vector search solves finding neighbours in
  a large corpus; CareerScope never searches a large corpus.
- **Embeddings need a model.** Generating them means an external provider
  call per job/profile (cost, permitted-use evidence B-06, data-sharing
  disclosure) or a self-hosted model (VPS capacity that does not exist yet).
  The AI gateway is disabled by default with a $1 cap; bulk embedding would
  be the first always-on AI spend.
- **Explainability regresses.** A cosine similarity cannot produce the
  per-dimension evidence the product promises. Semantic score could only be
  an additional opaque dimension, which conflicts with the transparency rule
  that unknown or unexplainable inputs are labelled, not hidden in a number.
- **Operational cost is real but small.** `pgvector` on the planned VPS
  PostgreSQL is a standard extension; HNSW indexes at this scale are trivial.
  The blocker is not the extension, it is the embedding pipeline and its
  privacy/cost gates.

## Decision

Do not adopt `pgvector` now. Revisit only when at least one trigger holds:

1. A shared, permitted-use-cleared job corpus exists and candidate-side
   retrieval over more than a few thousand postings is a real feature.
2. Deterministic matching quality is measured inadequate on labelled data
   (precision/recall against candidate feedback), and a semantic dimension
   is the proposed fix.
3. An embedding route exists inside the approved AI constraints (permitted
   use, ZDR, cost cap) or a self-hosted model fits the VPS budget.

## Benchmark required before any adoption

- Labelled set from candidate feedback (saved/applied vs dismissed) with the
  deterministic score as baseline.
- Offline comparison: deterministic only vs deterministic + semantic
  dimension, reporting precision@10 and rank correlation, per dimension
  contribution still shown to the candidate.
- Cost per 1,000 jobs embedded and per query, measured, not estimated.
- Privacy review: what text leaves the system, retention at the provider,
  and the disclosure wording, before any production call.

Until a trigger and that benchmark exist, item 7.13 stays partial: the
evaluation is done, adoption is conditional and unbuilt.
