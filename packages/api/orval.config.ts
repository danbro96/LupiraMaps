import { defineConfig } from 'orval';
import { bffClients, resourceInvalidation } from '@danbro96/lupira-config-orval';

// One spec — the merged BFF surface — in two flavours, because the split is per call site, not per
// app. `query` is for anything read straight off the server; `fetch` is for callers that own their
// own caching: the mobile app, whose hand-written hooks key a persisted read cache, and its location
// device registration. Both call `@danbro96/lupira-http`'s transport seam, which each app fills in;
// models are generated once and shared.
//
// A mutation refreshes its own service; geo-api place writes also move the BFF's hotspots.
const service = resourceInvalidation();

export default defineConfig(
  bffClients('../../openapi/LupiraMapsBff.json', {
    query: {
      mutationInvalidates: (context) => [
        ...service(context),
        {
          onMutations: context.mutations.filter((m) => m.path.startsWith('/geo-api/')).map((m) => m.operationName),
          invalidates: ['getHotspots'],
        },
      ],
    },
  }),
);
