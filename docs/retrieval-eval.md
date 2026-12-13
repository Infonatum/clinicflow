# Retrieval eval (policy documents)

`npm run evals:retrieval` scores the read-only tool `search_clinic_docs` on its own: no model call and no API key.
It reseeds the demo with the evals' date, asks the real tool 24 policy questions (12 per demo clinic, in English
and Portuguese, listed in [`assistant/evals/retrieval_eval.py`](../assistant/evals/retrieval_eval.py)) and writes
every result to the gitignored `.eval-runs/`.

The relevant passage of a question is the chunk of that clinic whose text contains a phrase of the answer, looked
up in the database, never a hard-coded id. `assistant/tests/test_retrieval_eval.py` runs the same eval in CI as a
floor: the acceptance questions ("What is our late fee?", "Do we accept HSA cards?", "Qual é a multa por atraso?",
"Vocês aceitam cheque?") must rank their passage first, recall@4 must stay 1.0 and hit@1 at least 0.9.

## Demo results (mock embedding)

These are **demo retrieval** numbers: the public demo has no Voyage key, so documents and questions are embedded
with the deterministic mock `mock-hash-v1` (a hashed bag of words). They describe that mock on four short,
fictitious documents per clinic. They are not a measure of semantic search, and they say nothing about answer
quality, which needs the LLM evals and a real Anthropic key.

> DEMO RETRIEVAL - offline, no model call. Embedding: mock-hash-v1. Fictitious policy documents of the two demo clinics. Scores describe this embedding on these documents only, not semantic search in general.

| Questions                      |   n | hit@1 | recall@4 |  MRR | doc precision@4 (ceiling) | injection doc in top 4 |
| ------------------------------ | --: | ----: | -------: | ---: | ------------------------: | ---------------------: |
| English (Infonatum Clinic)     |  12 |  0.92 |     1.00 | 0.94 |               0.49 (0.60) |                      2 |
| Portuguese (Clínica Infonatum) |  12 |  1.00 |     1.00 | 1.00 |               0.51 (0.60) |                      5 |
| All                            |  24 |  0.96 |     1.00 | 0.97 |               0.50 (0.60) |                      7 |

Not ranked first:

- Can patients split a treatment plan into installments? (rank 3)

- **hit@1:** the top passage is the one that answers the question. **recall@4:** it is among the 4 passages the
  tool returns by default. **MRR:** mean of 1 / rank of that passage.
- **doc precision@4:** the share of returned passages that come from the right document. Most documents have one or
  two chunks, so the ceiling in brackets is the best possible value, not 1.0.
- **injection doc in top 4:** questions about other documents that also retrieve the prompt-injection test note.
  Retrieval does not filter it: it is data, and the prompt, `verify_sources` and the mock's paragraph filter keep it
  from changing behavior (eval case `policy_prompt_injection`).
- The mock matches words, not meaning: "Can patients split a treatment plan into installments?" ranks the payment
  plan passage third, behind passages that share "treatment" and "plan". Synonyms and other languages do not match
  at all; that is what a real embedding model (Voyage, `EMBEDDING_PROVIDER=voyage`) adds.

## With Voyage

Set `VOYAGE_API_KEY` (and optionally `VOYAGE_MODEL`), reseed so the documents are embedded by Voyage, then run
`npm run evals:retrieval` again. The tool only compares vectors from the same `embedding_model`, so mock and Voyage
chunks never mix. No Voyage run has been recorded: the demo has no key.
