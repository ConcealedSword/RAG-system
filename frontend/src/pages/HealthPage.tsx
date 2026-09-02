import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../api/client";

interface HealthResponse {
  overall_ok: boolean;
  [key: string]: unknown;
}

export default function HealthPage() {
  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: () => apiFetch<HealthResponse>("/health"),
  });

  return (
    <section className="bg-white rounded-lg shadow p-4">
      <h2 className="text-lg font-semibold mb-3">Backend Health Check</h2>
      {healthQuery.isError && (
        <p className="text-red-600 text-sm">
          Error reaching API: {(healthQuery.error as Error).message}
        </p>
      )}
      {healthQuery.data && (
        <pre className="bg-gray-50 border border-gray-200 rounded p-3 text-xs overflow-x-auto">
          {JSON.stringify(healthQuery.data, null, 2)}
        </pre>
      )}
      {!healthQuery.data && !healthQuery.isError && (
        <p className="text-gray-500 text-sm">Checking...</p>
      )}
    </section>
  );
}
