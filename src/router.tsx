import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { accountCacheKey, scopedQueryKeyHash } from "./lib/account-current";

export const getRouter = () => {
  // Agency A1b: the current account is part of every query hash, so cached data never crosses accounts.
  const queryClient = new QueryClient({ defaultOptions: { queries: { queryKeyHashFn: (key) => scopedQueryKeyHash(key, accountCacheKey()) } } });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
