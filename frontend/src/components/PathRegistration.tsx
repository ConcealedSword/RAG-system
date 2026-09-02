import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listPaths, registerPath, removePath } from "../api/ingestion";
import PathBrowserModal from "./PathBrowserModal";

export default function PathRegistration() {
  const queryClient = useQueryClient();
  const [newPath, setNewPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [browserOpen, setBrowserOpen] = useState(false);

  const pathsQuery = useQuery({ queryKey: ["registered-paths"], queryFn: listPaths });

  const registerMutation = useMutation({
    mutationFn: registerPath,
    onSuccess: () => {
      setNewPath("");
      setError(null);
      queryClient.invalidateQueries({ queryKey: ["registered-paths"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const removeMutation = useMutation({
    mutationFn: removePath,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["registered-paths"] }),
  });

  return (
    <section className="bg-white rounded-lg shadow p-4">
      <h2 className="text-lg font-semibold mb-3">Registered Paths</h2>

      <form
        className="flex gap-2 mb-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (newPath.trim()) registerMutation.mutate(newPath.trim());
        }}
      >
        <input
          className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm"
          placeholder="M:\Personal Projects\AI Notes  (folder or file)"
          value={newPath}
          onChange={(e) => setNewPath(e.target.value)}
        />
        <button
          type="button"
          onClick={() => setBrowserOpen(true)}
          className="border border-gray-300 text-gray-700 px-4 py-2 rounded text-sm font-medium hover:bg-gray-50"
        >
          Browse...
        </button>
        <button
          type="submit"
          disabled={registerMutation.isPending}
          className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium disabled:opacity-50"
        >
          {registerMutation.isPending ? "Adding..." : "Add path"}
        </button>
      </form>

      {error && <p className="text-red-600 text-sm mb-3">{error}</p>}

      {pathsQuery.isLoading && <p className="text-gray-500 text-sm">Loading...</p>}
      {pathsQuery.data && pathsQuery.data.length === 0 && (
        <p className="text-gray-500 text-sm">No paths registered yet.</p>
      )}

      <ul className="divide-y divide-gray-100">
        {pathsQuery.data?.map((p) => (
          <li key={p.id} className="flex items-center justify-between py-2 text-sm">
            <span className="font-mono text-gray-800">{p.host_path}</span>
            <button
              onClick={() => removeMutation.mutate(p.id)}
              disabled={removeMutation.isPending}
              className="text-red-600 hover:underline text-xs disabled:opacity-50"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>

      {browserOpen && (
        <PathBrowserModal
          onClose={() => setBrowserOpen(false)}
          onSelect={(hostPath) => {
            setNewPath(hostPath);
            setBrowserOpen(false);
          }}
        />
      )}
    </section>
  );
}
