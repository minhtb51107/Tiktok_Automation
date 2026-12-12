# Production AI contracts and saved-draft recovery

## Pronunciation

The existing AI provider uses JSON-object mode. Grouped pronunciation requests expect the `pronunciation-resolution/2` envelope. Each decision returns a short reference bound to the source, Studio item, current input digest and token position. It also returns the exact token and IDs of the offered context segments. The validator binds those references to the saved input and checks that an expansion is structurally compatible with the abbreviation. The response is limited to six decisions to fit the existing output budget. An empty envelope is a valid result. Unresolved material terms still require review. Colloquial address markers with a clear grammatical role and unfamiliar tokens retained as written are reported as pronunciation advisories.

Accepted contextual readings are recorded as `MACHINE_INFERRED_CONTEXT`. They apply to the exact token position and narration input digest. The same abbreviation can have separate readings at different positions. Source and display text are preserved. Registered evidence and spelling checks do not independently verify meaning or the resulting Kokoro pronunciation.

Malformed JSON, schema errors and rejected evidence have separate error codes. Validation failures keep bounded, sanitized model evidence through the existing inference ledger. The historical fallback record remains intact when an explicitly authorized saved-draft recovery makes one corrected protocol attempt. Requests, including failures, remain subject to the existing budget.

## Root topic and editorial recovery

New root-topic responses cite offered segment IDs. The backend reconstructs excerpts from the source. Existing cache records remain readable. The legacy quote validator permits canonical Unicode and whitespace equivalence when a match is unique.

Saved-draft recovery checks permalink and author identity against the collection and corroborates original text against the verified source record or its exact persisted capture. It checks the current selection against cached editorial assessment and relationship evidence. The duration optimizer can use verified, cached alternatives already available in the session. Recruitment announcements with multiple independent job-ad signals are filtered by author intent.

Run the existing launcher from the primary workspace, with automation disabled before starting and with the authorized production data root and saved batch ID supplied explicitly.

```powershell
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 `
  -Action Start -BatchPilot -DataRoot '<existing data root>' `
  -ResumeEditorialBatch '<saved batch UUID>'
```

Run authorized saved batches sequentially. The launcher uses the original shared daily budgets and records its report under `standalone-acceptance` in the selected data root. Discovery stays disabled in this mode. Assessments and audio with matching identities are reused. The saved review state and the run report distinguish machine decisions, unresolved human review and validated video artifacts.

If an editorially cleared session reaches Kokoro and hits a resource stop, add `-RetryEditorialTts -SessionId '<saved session UUID>'` to that batch's start command on a host with sufficient headroom. The runtime checks the old worker's exit and the exact selected and normalized input before using the existing bounded TTS recovery. The explicit retry stays within that session and runs with new inference and discovery disabled.

For a saved draft held on pronunciation, or stopped before synthesis by a numeric-context warning, add `-RecoverDraftPronunciation -SessionId '<saved session UUID>'` to the same batch command. This mode uses the exact saved selection and existing editorial evidence. It can replay the saved ledger response against matching occurrence identities and records each accepted, rejected or unresolved decision. New AI requests and discovery are disabled. Literal draft fallbacks preserve the original token and record its position and input hash. Unsafe numeric input and material ambiguity still require review. The usual render and publishing checks continue to apply.

For a saved draft blocked by `LOCAL_MEDIA_REQUIRED` with all measured narration present, add `-RecoverDraftMedia -SessionId '<saved session UUID>'` to the saved batch command. It checks the exact selection and existing WAVs before re-entering the render pipeline. It does not synthesize missing narration or start discovery or AI. Automatic drafts check the selected source attachments before TTS, reuse verified cache entries, and use the existing public image downloader for exact captured URLs when needed. A missing essential attachment or an unsupported source format still blocks the draft.
