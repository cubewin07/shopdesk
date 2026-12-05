# Managed Agents vs. the built-in autopilot (spec §6.11)

**Decision:** keep the autopilot on the Messages API tool runner (`client.beta.messages.toolRunner`). Revisit Managed Agents if the autopilot ever needs long-running, multi-turn sessions or work that runs while the host is off.

## What we compared

| | Tool runner (built) | Managed Agents |
|---|---|---|
| Who runs the loop | the SDK, inside ShopDesk | Anthropic, in a hosted session |
| ShopDesk's tools | plain functions on the host | custom tools: every call goes host → ShopDesk → back to the session |
| Where buyer data lives | the request only; nothing kept server-side beyond normal API handling (we send `thread: false`) | in the hosted session's history until we delete the session |
| Shape | one short request per conversation, ending in a structured decision | an agent with its own loop; we would still have to force the "decision, not send" contract |
| Status, cost | GA Messages API + beta tool-runner helper; tokens only | beta; session runtime is billed on top of tokens |
| Code in the app | ~100 lines (`src/autopilot/claude-model.ts`) | about the same: session create, event stream, tool round trips, cleanup |

## Why

- **Every tool still runs on the host.** Products, orders, chat history and the handbook live in ShopDesk's local SQLite. With Managed Agents each lookup becomes a custom-tool round trip, so it saves no infrastructure.
- **The autopilot is a workflow, not an agent** (spec §6.11). The app decides when to run, scopes the tools to one shop, and acts on one structured decision through the §6.4 pipeline. That is exactly what a single tool-runner call gives us, and the SDK already owns the loop.
- **Less buyer data in hosted state.** A hosted session keeps the conversation until we delete it; the per-request API keeps nothing we must clean up.
- **Cost and stability.** No extra session-runtime bill, and no dependence on a beta service for the shop's core job.

## When to look again

- The owner wants the assistant to work while the Mac is off, or on tasks longer than one conversation (for example, daily summaries across shops).
- Anthropic adds a feature there that the Messages API lacks and the autopilot needs.
