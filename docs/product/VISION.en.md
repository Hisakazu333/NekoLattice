# NekoLattice Vision — Personal Computing Fabric

[简体中文](VISION.md) · [Current status](STATUS.en.md) · [Roadmap](ROADMAP.en.md)

> This document describes long-term exploration areas, not shipped features or delivery commitments. See [STATUS.en.md](STATUS.en.md) for current capabilities and [ROADMAP.en.md](ROADMAP.en.md) for active milestones.

## 1. From moving files to sharing capabilities

Personal devices have different strengths: phones are always at hand, laptops run daily work, workstations provide compute, and NAS boxes hold storage. Today people still shuffle files manually and rebuild context across devices.

NekoLattice Core’s long-term goal is a user-controlled **Personal Computing Fabric**—not merging every device into one OS, but letting separate devices collaborate under shared identity, authorization, state and communication contracts. Devices do not need to stay online continuously, and sharing one resource never opens an entire machine.

- **NekoLattice Core**: shared communication, resource and operation contracts.
- **NekoLattice**: standalone desktop transfer, device management, remote workspace and capability control.
- **NekoPapa**: desktop AI agent handling planning and tool calls.
- **NekoBuddy**: mobile companion and personal device entry point.
- **Third-party apps**: integrate via open adapter contracts and Local Bridge.

AI is optional—ordinary users, developers and automation scripts can use the same fabric directly. NekoLattice Core never handles model inference, long-term memory or upper-layer app semantics.

## 2. Exploration areas

| Area | What it enables | Key engineering problems |
| --- | --- | --- |
| Unified workspace & virtual FS | Browse and edit authorized remote project files on demand | Range reads, local caching, version checks, disconnect semantics and write conflicts |
| Distributed search | Search across your own authorized devices without central uploads | Local indexing, query fan-out, permission filtering and result merging |
| App & compute sharing | Invoke specialized tools or GPU/CPU build/render jobs on a suitable machine | Typed inputs/outputs, capability discovery, quotas, timeouts, cancellation and isolation (not an unrestricted shell) |
| Hardware sharing | Use authorized printers, external storage or peripherals on demand | OS permissions, streaming, visible usage indicators; audio/video off by default |
| Event-driven automation | Trigger authorized workflows from file changes, downloads or build events | Typed events, deduplication, loop prevention and retries |
| Handoff & environment migration | Resume tasks on another computer or phone; move selected workspace/skill context | Versioned app snapshots, bundles, dependency checks and verified rollback |
| Personal data vault | Encrypted versioned backups across your own devices | Content addressing, incremental snapshots, retention and restore drills |
| Temporary collaboration | Time-limited access to selected resources or tasks without permanent pairing | Scoped ACLs, expiry, revocation and audit trails |
| Cross-device notifications & single-app view | Observe authorized task outcomes or interact with one approved window | Privacy filtering, OS capture/input boundaries and visible local indicators |

## 3. Target architecture & contracts

```mermaid
flowchart TD
    subgraph P["Products & callers"]
        ND["NekoLattice"]
        NP["NekoPapa"]
        NB["NekoBuddy"]
        APP["Third-party apps / CLI"]
    end
    P --> AD["Adapter / Local Bridge / SDK / MCP"]
    AD --> CAP["Resource & capability directory"]
    AD --> POL["Permissions & execution policy"]
    CAP --> POL
    POL --> DATA["Data: files / bundles / search / backup"]
    POL --> EXEC["Operations: tools / tasks / compute"]
    POL --> EVT["Events: state / notifications / automation"]
    DATA --> CORE["NekoLattice Core: identity / sessions / messages / transport"]
    EXEC --> CORE
    EVT --> CORE
    CORE --> DESK["Desktop nodes"]
    CORE --> MOB["Mobile nodes"]
    CORE --> NAS["Storage & compute nodes"]
```

Shared contracts center on explicit semantics rather than service topology:
- **Resource contract**: identity, host node, type, version, scope and availability.
- **Operation contract**: capability name, parameter schema, required permissions, side effects and error model.
- **Task contract**: stable request ID, lifecycle, progress, cancellation, retry limits and artifact references.
- **Event contract**: source, event ID, timestamp, subscription scope, deduplication and cursor recovery.
- **Security contract**: separate authentication and authorization, revocation, auditing and explicit approval for sensitive actions.

## 4. Security and platform boundaries

- Trusting a device never implies unrestricted access. Experimental remote workspace already requires per-device folder grants and isolates terminal sessions inside Docker when enabled; future capabilities require their own resource scopes, expiry, revocation and visible indicators.
- Mobile integration through NekoBuddy must stay within OS-provided sharing, file picking, permission and background APIs without assuming private-data access or permanent background execution.
- Public relay modes expose connection metadata (IP addresses, timing) and must always be disclosed honestly. Resource paths, index summaries and logs are also privacy-sensitive and belong under data minimization.

## 5. Order of exploration

1. Read-only resource directories and authorized local search.
2. Typed application tool calls with explicit permissions (replacing raw shells).
3. Reliable event subscriptions and cross-device automation.
4. Compute sharing, encrypted backups, mobile handoff, temporary collaboration and plugins once core contracts mature.

Every candidate moves onto [ROADMAP.en.md](ROADMAP.en.md) only after concrete user scenarios, protocol contracts, failure/permission designs and reproducible end-to-end tests exist.
