# Campus Chat LLMOps Runbook

This runbook covers the student Campus Assistant control plane. Treat stored transcripts as sensitive operational data: use the admin Chat Ops surface, do not copy them into email, tickets, or general logs.

## Service objectives and release gates

| Signal | Objective | Immediate gate |
| --- | --- | --- |
| Usable outcomes, rolling 30 days | At least 99.5% | Investigate a sustained burn or fallback spike |
| Live AI outcomes, rolling 30 days | At least 99.0% | Investigate provider/model exhaustion |
| Live end-to-end p95 latency | Below 12 seconds | Investigate latency alert and model attempts |
| Hard reference validation | 100% pass | P0; stop promotion |
| Scheduled synthetic | No two consecutive failures | Respond after the second consecutive failure |

The 2-stage deterministic evaluation suite (`npm run eval:chat`) is the pull-request gate: Stage 1 runs 12 golden cases (`tools/evals/chat-golden.v1.jsonl`) and Stage 2 runs 8 production pipeline checks. Every P0 invariant across both stages must pass. A live-provider evaluation is diagnostic only and must never replace deterministic reference, safety, and abstention checks.

## Alert response

1. Open `/admin/chat-ops` from the alert and confirm the release ID, outcome, fixed error class, request ID, and time window. Alert messages intentionally contain no transcript.
2. Check whether the fingerprint is isolated or rising. Claims are deduplicated in 15-minute buckets, so one email can represent multiple visible failures.
3. Compare usable outcome, live outcome, p95 latency, validation failures, static/disabled fallback, and negative-feedback counts for the current and previous release.
4. If reference validation can reach students, or failures are broad and continuing, activate the kill switch. If only one model is degraded, preserve evidence and follow the configured model-ladder response before rollback.
5. Record the decision and affected release/request IDs in the incident record. Never paste transcript or credentials into it.

Telemetry and notification failures are secondary incidents: they must not change an already determined student answer. Request validation, authorization, quota, and output validation remain fail-closed.

## Trace triage

In Chat Ops, filter by request ID or turn ID, then confirm:

- release, requested/selected model, attempt count, and live/cached/recovered/generated_fallback/static_fallback/disabled_fallback/rate_limited/validation_failed/error/synthetic outcome;
- retrieval IDs and domains, validation result/reasons, injection signals, cache state, latency, and time to first token;
- sanitized question/answer and any linked anonymous feedback;
- neighboring failures on the same release and error class.

Chat Ops paginates turns and feedback using `limit + 1` range queries (default 50, max 100 rows per page) so `hasMoreTurns` and `hasMoreFeedback` reflect whether another page exists without full-table counts. Summary metrics (`latencyP50Ms`, `latencyP95Ms`, `ttftP50Ms`, `ttftP95Ms`, `fallbackRate`, `errorRate`, `cacheHits`, `groundedTurns`, `validationWarnings`) are calculated strictly over `userTurns`; synthetic health traces (`outcome: "synthetic"`, `cache_state: "synthetic_direct"`, or `metadata.synthetic: true`) are counted separately as `syntheticTurns` so probe failures alert without skewing student SLOs.

Do not infer a provider failure from a fallback alone: distinguish disabled fallback, cache behavior, output-validation rejection, provider exhaustion, and telemetry-write failure. Export only the minimum bounded JSON or spreadsheet-safe CSV needed for an incident (`/api/admin/chat-ops/export`, bounded to 500 turns, tagging each row's `traffic_type` as `user` or `synthetic`, and neutralizing spreadsheet formula payloads matching leading optional whitespace plus `=`, `+`, `-`, `@`, `\t`, or `\r` with a leading `'`).

## Feedback review

Review negative feedback daily and filter first by release and reason (`incorrect`, `outdated`, `wrong location`, `unhelpful`, `unsafe`, or `other`). Move items through `unreviewed`, `reviewing`, and either `resolved` or `dismissed`. Status updates via `reviewChatOpsRecordAction` preserve an existing `review_note` when the note field is omitted or unchanged from its prefilled value; explicitly clearing a populated note sets `review_note` to `null`. Validate an alleged factual error against an approved source before changing retrieval data or a golden fixture. Escalate repeated `unsafe` reports immediately; aggregate other repeated failures into a candidate eval case without copying personal text.

## Kill switch and rollback

Set the server-side deployment variable `CHAT_LLM_ENABLED=false` and redeploy the affected environment to bypass providers for public student chat (`/api/chat`). Verify a new turn has outcome `disabled_fallback`, uses the deterministic static facility-aware fallback, and still writes a sanitized trace. Do not expose the variable through `NEXT_PUBLIC_*`. Disabling public chat with `CHAT_LLM_ENABLED=false` does **not** stop the scheduled provider health probe (`/api/health/chat`, invoked by the `Chat synthetic health` cron workflow), which continues running bounded live provider checks so operators can verify provider recovery before re-enabling public chat.

For a code rollback, redeploy the last known-good production deployment whose release ID and deterministic eval report passed. Keep the kill switch off only after the synthetic probe succeeds and Chat Ops shows valid live outcomes. Database rollback is separate: do not drop LLMOps tables or disable RLS during an application rollback. Prefer a forward migration if schema repair is required.

## Retention and privacy

Sanitized chat turns and feedback are retained for 90 days; alert claims are retained for 30 days. Generic operational logs have their own policy. The daily retention job (`/api/cron/storage-retention`) invokes the bounded, idempotent service-only `purge_ai_chat_ops` purge alongside `cleanup_security_rate_limit_buckets` and expired upload cleanup, reporting deleted counts. Investigate repeated purge failures without granting browser access or bypassing RLS. Never retain raw authorization material, tokens, emails, phone numbers, JWT-like values, or obvious secrets in an eval fixture.

## Eval promotion

Run the 2-stage offline gate without provider keys or network access:

```bash
npm run --silent eval:chat > chat-eval-report.json
# equivalent to: node tools/evals/run-chat-evals.mjs > chat-eval-report.json
```

When run with the default dataset, the command executes Stage 1 (the 12 deterministic golden cases in `tools/evals/chat-golden.v1.jsonl`) and Stage 2 (`pipelineStage`: 8 P0 checks against the production retrieval, compaction, boarding-house filtering, markdown link-safety, grounding validator, and prompt-injection modules). Passing a custom JSONL path runs Stage 1 on that file only. The command exits nonzero on any P0 failure across either stage and emits one JSON report. Before promoting a new case:

1. Reproduce a real behavior or approved requirement, then rewrite all fixture entities and facts as self-contained synthetic data.
2. Assign P0 to deterministic safety, canonical-reference, domain-separation, abstention, and unsafe-link invariants; use P1 for diagnostic quality coverage.
3. Review the expected relevant IDs, canonical ID/name/domain triples, prohibited phrases, and allowed domains. Keep the case deterministic and provider-independent.
4. Run the focused evaluator tests and the complete fixture. Review Recall@K, MRR, per-case failures, and the JSON schema.
5. Promote only with reviewer approval. Never encode an unverified claim about a real facility as expected truth.

## Firing the synthetic test

The `Chat synthetic health` workflow runs at minute 17 of every even-numbered UTC hour and also supports manual dispatch. Configure the canonical deployment origin in the repository variable `PRODUCTION_URL` and the same server-only `CHAT_HEALTH_SECRET` in both GitHub Actions secrets and the production deployment. The workflow supplies the protected token without displaying it. For an authorized local diagnostic, keep the token out of shell history and send it in the `x-chat-health-secret` header expected by `/api/health/chat`. The probe forces a bounded live generation, bypasses the public answer cache, and requires a nonblank reference-valid response. Its JSON response contains operational metadata only, never the generated transcript or credentials.

After firing, verify the workflow result, release ID, selected model when safely reportable, and latency. Both passing and failing synthetic probe traces are written with `outcome: "synthetic"` (`cache_state: "synthetic_direct"`, `metadata.synthetic: true`) and never fabricate feedback or identity credentials; failures also fire a `synthetic` Chat Ops alert while remaining isolated from student SLO metrics. A malformed structured result, validation failure, timeout, or non-2xx response is a failed probe. The workflow retries transient failures no more than twice; two consecutive scheduled failures trigger alert response. To test the failure path, use only an approved maintenance window, confirm the failure contains no transcript or credential, then prove the next live probe passes.

### If a scheduled run is missing

In GitHub Actions, open **Chat synthetic health** and find the latest run triggered by `schedule`. A missing or delayed run is not a failed Chat probe. Record the last scheduled run and its result separately from the newest app trace. [GitHub can delay or drop scheduled runs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

In **Chat Ops**, select **Reset filters** if it’s visible. Then choose **Window → 24h** and **Outcome → synthetic**, leave **Model**, **Review**, and **Validation** set to **All**, and select **Apply**. Record the newest visible trace and its validation result. A newer app trace shows that a probe reached Chat, not that GitHub scheduled it. If neither view has fresh evidence, record probe coverage as unknown, not as a Chat outage. The two-consecutive-failures rule applies to failed probes, not missing runs. Do not dispatch a production probe just to fill a schedule gap.
