# Hub proxy

ntpo no longer has a hub relay: no server mounts `/hub/nodes/<nodeId>/` or serves the old
`hubProxy.*` RPCs, so a client paired only to a hub cannot reach the hub's nodes through it.
The node list itself still belongs to [HubNodes](../../apps/server/src/hubNodes/HubNodes.ts).

Two pieces stay on purpose:

- The `hub:proxy` scope. Signed sessions decode their scopes strictly, so a build that no longer
  knew the scope would reject every stored session and pairing link that carries it. It is still
  granted only on request and never implied by another scope.
- The client's `hub-proxy` route kind and its helpers in `packages/client-runtime/src/connection/`.
  Saved catalogs can hold such routes, and the catalog must keep decoding them. A route of this
  kind now finds no relay on the hub and shows the node as unreachable.
