# FateDB

- Gates: `bun run check`, `bun run specs:prove`, `bun run semguard:check`.
- Spock: `specs:check` checks the original positive models, including liveness and deadlock requirements. `specs:prove` uses explicit invariant-only `proof_fixed*` projections only where induction cannot check temporal/deadlock requirements; never remove those requirements from the original positive models. Safety bug witnesses explicitly omit inherited temporal properties so their expected invariant counterexample can be graded.
- Hosted ops: throwaway deploys go only to `lostera-individual-account` (`*.lostera.me.cloudflare.dev`, behind Access); never delete durable resources without approval.
