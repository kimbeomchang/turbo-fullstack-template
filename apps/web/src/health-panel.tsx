import { useQuery } from '@tanstack/react-query';
import { healthOptions } from './health';

export function HealthPanel() {
  const health = useQuery(healthOptions());
  return (
    <section aria-labelledby="health-heading">
      <h2 id="health-heading">API health</h2>
      {health.isFetching ? (
        <p role="status">Checking the API…</p>
      ) : health.isError ? (
        <p role="alert">{health.error.message}</p>
      ) : (
        <p role="status">API is healthy</p>
      )}
      <button type="button" onClick={() => void health.refetch()} disabled={health.isFetching}>
        {health.isError ? 'Retry' : 'Check again'}
      </button>
    </section>
  );
}
