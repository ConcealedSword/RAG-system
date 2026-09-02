import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { browsePath } from "../api/ingestion";
import Modal from "./Modal";

export default function PathBrowserModal({
  onSelect,
  onClose,
}: {
  onSelect: (hostPath: string) => void;
  onClose: () => void;
}) {
  const [currentPath, setCurrentPath] = useState<string | undefined>(undefined);

  const browseQuery = useQuery({
    queryKey: ["browse", currentPath ?? "__root__"],
    queryFn: () => browsePath(currentPath),
  });

  return (
    <Modal title="Select a folder or file" onClose={onClose} widthClassName="max-w-xl">
      {browseQuery.isLoading && <p className="text-gray-500 text-sm">Loading...</p>}
      {browseQuery.isError && (
        <p className="text-red-600 text-sm">{(browseQuery.error as Error).message}</p>
      )}

      {browseQuery.data && (
        <>
          <div className="flex items-center gap-2 mb-3 text-xs">
            <span className="font-mono text-gray-600 truncate">{browseQuery.data.path}</span>
          </div>

          <div className="flex items-center justify-between mb-3">
            <button
              className="text-xs text-blue-600 hover:underline disabled:opacity-40 disabled:no-underline"
              disabled={!browseQuery.data.parent}
              onClick={() => setCurrentPath(browseQuery.data!.parent ?? undefined)}
            >
              ↑ Up one level
            </button>
            <button
              className="px-3 py-1.5 rounded bg-blue-600 text-white text-xs font-medium"
              onClick={() => onSelect(browseQuery.data!.path)}
            >
              Use this folder
            </button>
          </div>

          <div className="border border-gray-200 rounded divide-y divide-gray-100 max-h-80 overflow-y-auto">
            {browseQuery.data.entries.length === 0 && (
              <p className="text-gray-400 text-sm p-3">Empty folder.</p>
            )}
            {browseQuery.data.entries.map((entry) => (
              <button
                key={entry.host_path}
                className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 hover:bg-gray-50 ${
                  !entry.supported && !entry.is_dir ? "text-gray-300" : "text-gray-800"
                }`}
                disabled={!entry.is_dir && !entry.supported}
                onClick={() =>
                  entry.is_dir ? setCurrentPath(entry.host_path) : onSelect(entry.host_path)
                }
              >
                <span>{entry.is_dir ? "📁" : "📄"}</span>
                <span className="truncate">{entry.name}</span>
                {!entry.is_dir && !entry.supported && (
                  <span className="text-xs text-gray-300 ml-auto">unsupported</span>
                )}
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
