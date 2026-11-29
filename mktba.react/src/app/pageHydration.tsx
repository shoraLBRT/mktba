import { HydrationBoundary, type DehydratedState } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';

/** The state with every query that has no fetch moment stamped as fetched now. */
const stampedNow = (state: DehydratedState): DehydratedState => {
  const now = Date.now();
  return {
    ...state,
    queries: state.queries.map((query) =>
      query.state.dataUpdatedAt ? query : { ...query, state: { ...query.state, dataUpdatedAt: now } }),
  };
};

/**
 * `HydrationBoundary` for a loader's `dehydratePage` state (`queryClient.ts`): the data counts as fetched when the
 * page got it, so it stays fresh for the query client's stale time as before. Stamped once per state, so
 * a later render does not overwrite what the browser fetched since.
 */
export const PageHydration = ({ state, children }: { state: DehydratedState | undefined; children: ReactNode }) => {
  const stamped = useMemo(() => (state ? stampedNow(state) : state), [state]);
  return <HydrationBoundary state={stamped}>{children}</HydrationBoundary>;
};
