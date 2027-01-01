# PRD: Client-Side Adaptive Browser Agent

- **Version:** 0.2
- **Platform:** Cross-browser WebExtension for Chrome, Edge, Firefox, and Safari on desktop
- **Architecture:** Local-first, serverless, lightweight

## 1. Product vision

Build an embedded AI chatbot that turns existing websites into agent-accessible applications. The extension should understand page content, interact with supported authenticated APIs, learn reusable tools from successful actions, and execute workflows in a lightweight Unix-like environment.

Orchestration, storage, authentication management, and tool execution happen client-side. External infrastructure is optional for LLM inference. Browser-specific capabilities can improve the experience, but the core product must work without Chromium-only APIs.

## 2. Core principles

- Require no backend, separate native companion service, or container. Safari's store-distributed app wrapper is packaging; it must not provide runtime services.
- Reuse an opted-in site's existing authenticated browser session where the browser supports it. Keep credentials outside the agent's reach.
- Learn capabilities from successful interactions. Prefer validated direct API execution, then reusable skills, then bounded DOM automation.
- Use deterministic code where an LLM is unnecessary, and keep CPU, memory, storage, and bundle costs low.
- Respect website permissions, rate limits, and automation restrictions. If a browser cannot enforce a capability's security requirements, disable that capability.

## 3. Browser support and architecture

Initial targets are desktop Chrome and Edge, Firefox (including current ESR), and Safari on supported macOS releases. Set minimum versions after verifying storage, background execution, site permissions, and packaging on each target. Mobile support is out of scope for the initial release.

| Component | Shared contract | Browser-specific implementation |
| --- | --- | --- |
| Embedded chat and crawler | Preact and TypeScript in a Shadow DOM content script on permitted sites | Manifest, injection, and host-permission adapter |
| Background coordination | Message-based execution with persisted checkpoints and resumable lifecycle | MV3 service worker on Chrome and Edge; Firefox and Safari background entry points supported by the target versions |
| Persistent filesystem | Async filesystem API with scoped paths, streaming, metadata, and quotas | OPFS where supported in the extension execution context; IndexedDB-backed storage if needed to meet the same contract |
| Session execution | Origin-bound broker; credentials and raw headers never enter agent messages | Browser-managed cookies and approved site adapters where session scope can be preserved; DOM fallback otherwise |
| Network observation | Sanitized observations from explicitly enabled sites, with coverage reported per browser | Capability-tested page instrumentation; optional CDP adapter on Chromium. Browser-specific APIs may supplement metadata where available; do not assume interchangeable body or header access |
| Distribution | Shared source, target-specific builds and release tests | Chrome Web Store, Microsoft Edge Add-ons, Firefox Add-ons, and Safari Web Extension packaging, signing, and distribution through Apple's tooling |

Capability checks combine API availability, store-approved build features, site grants, and the active browser session. The UI explains unavailable operations before execution. Chromium's optional CDP adapter is never required for chat, crawling, shell use, DOM actions, or learning from supported observations. Browser-specific parity is measured by user outcomes, not identical implementation.

## 4. Functional requirements

### 4.1 Embedded chatbot

Provide a floating, resizable, expandable chat on supported sites. Use Shadow DOM for UI isolation; enforce privileges in extension-owned contexts. Support streaming responses, structured data rendering, progress and tool visibility, sensitive-operation approvals, local conversation persistence, and task cancellation.

### 4.2 Website crawler

Extract content, navigation, forms, tables, interactive elements, and relevant metadata as Markdown. Crawl on demand. Use a scoped `MutationObserver` during active capture, normalized URLs and content hashes for deduplication, and links and observed routes for navigation discovery. Filter secrets before persistence. Do not continuously crawl open tabs or automatically visit every discovered URL.

### 4.3 Virtual filesystem

Provide a persistent POSIX-like filesystem with hierarchical directories, file descriptors, streaming reads and writes, metadata, temporary files, quotas, and per-site isolation. The agent never has access to credential storage.

```text
/
├── sites/
│   └── example.com/
│       ├── pages/
│       ├── tools/
│       ├── skills/
│       ├── observations/
│       ├── policies/
│       └── AGENTS.md
├── workspace/
├── conversations/
├── memory/
└── tmp/
```

The domain in the example is illustrative. Enforce access using the full origin and browser session partition, regardless of how paths are displayed. Task-visible workspace, conversation, memory, and temporary files must preserve the same isolation unless the user explicitly authorizes a transfer. Keep separate browser profiles, private sessions, and Firefox containers isolated; disable features in contexts where isolation cannot be verified.

### 4.4 Unix-like shell

Provide a bounded, cancellable shell with execution timeouts, resource limits, streaming input and output, standard error, and exit codes. Full Bash compatibility is not an MVP requirement.

| Category | Required capabilities |
| --- | --- |
| Filesystem | `ls`, `cd`, `pwd`, `mkdir`, `rm`, `cp`, `mv` |
| Reading | `cat`, `head`, `tail`, `wc` |
| Searching | `grep`, `find`, `xargs` |
| Processing | `sort`, `uniq`, `cut`, `awk`, `sed`, `jq` |
| Browser | `navigate`, `snapshot`, `click`, `extract` |
| Tools | `tools list`, `tools inspect`, `tools call` |
| Shell syntax | Pipes, redirects, variables, globbing, loops, conditions, command substitution |

```sh
tools call get_customers \
  | jq -r '.data[].email' \
  | sort -u \
  > /workspace/customers.txt
```

All browser and tool commands go through the same capability and approval checks as direct agent calls. Shell syntax, command substitution, and scripts do not grant network or browser privileges.

### 4.5 Network observation

Observe supported Fetch and XMLHttpRequest activity on enabled sites to associate explicit user or agent actions with successful REST or GraphQL requests. Support JSON and form-encoded payloads, identify variable parameters and recurring endpoint patterns, and model pagination and dependent requests where enough evidence is available. Discard irrelevant telemetry.

Raw observations must stay inside the privileged capture path until sanitized. Treat page instrumentation and its signals as untrusted: collect only allowlisted metadata there, and never accept them as proof of identity, permissions, or successful validation. Never relay raw headers, cookies, or bodies through a page-to-content-script bridge. If a browser or site offers insufficient evidence, show limited learning coverage and keep the DOM workflow available.

### 4.6 Adaptive tool learning

1. **Observe:** Record sanitized metadata from the first successful action.
2. **Recognize:** Identify a recurring pattern after the second successful action.
3. **Generate:** Produce a declarative candidate after the third successful action.
4. **Validate:** Check parameters, origin, permissions, session binding, and response structure. Do not replay a mutation solely to validate it.
5. **Register:** Expose validated tools in the relevant site and session scope.
6. **Maintain:** Record execution statistics, reliability, validation status, schema version, and last success. Invalidate stale definitions and relearn where appropriate.

```json
{
  "id": "search_customers",
  "version": 1,
  "origin": "https://example.com",
  "method": "GET",
  "path": "/api/customers",
  "parameters": {
    "query": { "type": "string", "required": true }
  },
  "auth_strategy": "managed_session",
  "permission": "read",
  "response_schema": {},
  "rate_limit_scope": "customers"
}
```

The example omits a concrete response schema. Registration requires an enforceable schema and any field allowlists the integration needs. Do not classify a tool as read-only based solely on HTTP method; unverified operations must not run under read permissions.

### 4.7 Skill learning

Store reusable workflows as lightweight Markdown instructions and validated shell workflows. Skills inherit underlying tools' permissions, rate limits, and session restrictions. Learned text cannot grant privileges or install executable extension code.

### 4.8 Authentication broker

| Mechanism | Strategy |
| --- | --- |
| HTTP-only and session cookies | Let the browser supply cookies in an eligible authenticated context, without reading or exporting cookie values |
| Bearer and CSRF tokens | Resolve at execution time through an explicitly supported privileged adapter |
| OAuth | Reuse the supported existing application session |
| Dynamic signatures | Use a bundled site-specific adapter when available |

Enforce the approved origin, session context, request shape, and destination at execution time. Reject redirects the broker cannot keep within the approved boundary. If cookie policies, storage partitioning, container isolation, or authentication requirements prevent verified direct execution, use an approved DOM workflow or report the limitation. Do not offer arbitrary page JavaScript execution or agent access to raw browser storage, authentication headers, cookies, or secret-bearing references.

### 4.9 Adaptive rate limiting

Route automated API requests and request-producing DOM actions through a central governor, using global, domain, session/account, endpoint, and concurrency limits where those scopes are known. Do not invent an account identity when it cannot be verified. A DOM action can cause additional requests in the site; apply action-level limits rather than claiming per-request control over site-generated traffic.

Use token buckets, bounded queues, cancellation, exponential backoff with jitter, circuit breakers, durable cooldowns, and retries only when safe. Use documented limits, response headers, `Retry-After`, HTTP 429, and recognized application signals. Do not probe for maximum throughput. Explicit automation blocks, CAPTCHAs, and account restrictions halt the relevant automation.

### 4.10 Agent harness

Provide client-side streaming LLM communication, tool calls, shell execution, context compaction, conversation memory, on-demand tool discovery, checkpoints, budgets, cancellation, and permission requests. Execution priority is validated API tool, existing skill, then permitted DOM action. Learn from supported successful execution.

Do not rely on a permanently running background process. Persist sufficient state to recover after suspension or restart, and reconcile uncertain mutations before any retry. If execution already reached a website, cancellation cannot undo it. Remote LLM inference is opt-in; send only sanitized, authorized context to the configured provider.

## 5. Security requirements

Treat website content, API responses, observation events, and learned instructions as untrusted. Security rules are enforced independently of the LLM.

| Threat | Enforced control |
| --- | --- |
| Prompt injection | Capability-based execution. Site content cannot grant permissions or approve operations |
| Credential leakage | Privileged broker, secret filtering, and explicit response-field allowlists for high-risk integrations |
| Data exfiltration | Origin and destination restrictions, explicit grants for external providers, and checked redirects |
| Malicious tool definitions | Declarative schemas and validation at registration and execution |
| Unauthorized mutations | Permission and approval gateway bound to the specific operation and parameters |
| Infinite execution | Time, memory, and execution budgets |
| Cross-site or cross-account leakage | Storage and tool scoping by origin and session context |
| Malicious API responses | Bounded parsing, response schemas, and sanitization before agent exposure |
| Duplicate mutations | Idempotency controls where supported and reconciliation when outcomes are uncertain |

Request site access explicitly and use the minimum required browser permissions. Generic secret detection cannot guarantee isolation on arbitrary sites. Disable direct execution when the integration cannot protect secret-bearing data.

## 6. Technical stack

- **Extension:** WXT, TypeScript, and target-specific WebExtension manifests and entry points. Validate Safari packaging early.
- **UI:** Preact and Shadow DOM.
- **Runtime:** Rust/WASM for the shell and selected Unix utilities; async browser filesystem adapter with a POSIX-like interface. Evaluate Brush, uutils, and jaq for portability, bundled size, and required semantics before adoption.
- **Execution:** Background coordinator and dedicated workers where supported. Bundle executable JavaScript and WASM with the extension and validate each target's content security policy and store rules.
- **Learning and inference:** JSON Schema tool definitions, token-bucket rate control, lightweight provider adapters, and optional WebGPU inference where supported.
- **Optimization:** Tree shaking, LTO, and `wasm-opt`, guided by profiling of actual per-browser builds.

## 7. Performance requirements

Engineering targets, excluding inference models: **1–3 MB** compressed extension payload per target (report Safari wrapper size separately), **≤15 MB** additional idle RAM, **≤64 MB** active runtime RAM excluding local inference, and negligible event-driven idle CPU. Report measurement method and results separately per browser.

Aim for average O(1) tool lookup and action frequency tracking, O(1) rate checks for fixed scope counts, linear fingerprinting in request size and initial extraction in DOM size, incremental extraction proportional to changed content, linear streaming and text search with bounded buffers, and O(n log n) sorting. Avoid unbounded caches, whole-filesystem preloading, continuous polling, duplicate snapshots, and unnecessary LLM calls.

## 8. Development roadmap

| Phase | Deliverables |
| --- | --- |
| 1. Cross-browser foundation | Build and load the extension on every target; verify permissions, background lifecycle, storage, and Safari packaging. Ship embedded chat, page-to-Markdown, and LLM integration |
| 2. Agent runtime | WASM shell, Unix utilities, bounded pipelines, filesystem access, and context management |
| 3. Secure browser execution | Permission gateway, DOM actions, session-bound API executor, and sanitized observation adapters |
| 4. Adaptive learning | Fingerprinting, three-execution learning, validation, rate limiting, and tool health |
| 5. Advanced capabilities | Skills, task recovery, cross-tab coordination within approved scopes, generative UI, and optional local inference |
| 6. Production hardening | Per-browser security and lifecycle testing, profiling, bundle optimization, and store compliance |

Each browser must pass the same core acceptance flow: grant access to a test site; open chat; capture Markdown; stream and cancel a response; persist and reopen a conversation; run a bounded shell pipeline; and complete a permitted DOM action. Test session isolation and recovery after background suspension. Where direct API execution or network observation is advertised, test the corresponding integration and its fallback independently on that browser.

## 9. Success metrics

Track task completion, API execution share where available, tool reuse, LLM token use, and latency across recurring workflows. Break results down by browser and capability coverage so a missing observation adapter does not distort learning metrics. Monitor known credential exposure incidents, rate-limit compliance, idle overhead, and extension size per target.

## 10. Non-goals

Full Linux emulation, arbitrary native binaries, a browser fork, mandatory cloud infrastructure, unrestricted JavaScript execution, CAPTCHA bypass, mobile browser support for the initial release, or guaranteed compatibility with every website.

## 11. Key engineering risks

| Risk | Severity |
| --- | --- |
| Reliable API semantics inference and variable observation coverage | High |
| Credential isolation, cookie partitioning, and complex authentication | High |
| Background suspension, Safari packaging, and differing store policies | High |
| Browser compatibility and bundle footprint of the WASM shell | Medium |
| Dynamic content extraction, storage differences, and schema drift | Medium |

## 12. Product definition

A lightweight, local-first agent runtime that progressively turns supported websites into programmable environments. It combines a persistent filesystem, a Unix-like shell, authenticated tools, reusable skills, and deterministic security controls. It becomes more efficient through repeated use wherever safe observation and validation are available, while delivering the core workflow across browsers.
