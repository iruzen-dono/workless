"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { workspacesApi } from "@/lib/api";

/**
 * Only rendered when the user belongs to more than one workspace: with a
 * single one there is no choice to make, and a select that cannot change
 * anything would just be noise. Switching writes `users.current_workspace_id`
 * and every query in the shell follows the new space.
 */
export function WorkspaceSwitcher({ collapsed = false }: { collapsed?: boolean }) {
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: ["workspaces"],
    queryFn: () => workspacesApi.list(),
  });

  const switchTo = useMutation({
    mutationFn: (id: number) => workspacesApi.switch(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });

  const rows = data?.data ?? [];
  if (rows.length < 2) return null;

  const current = rows.find((row) => row.current) ?? rows[0];

  return (
    <div className="hidden border-t border-rule px-4 py-3 md:block">
      {!collapsed && (
        <p className="eyebrow mb-1.5">espace</p>
      )}
      <label className="sr-only" htmlFor="workspace-switcher">
        Changer d&apos;espace
      </label>
      <select
        id="workspace-switcher"
        value={current.id}
        onChange={(e) => switchTo.mutate(Number(e.target.value))}
        className="w-full rounded-md border border-rule bg-raised px-2 py-1 text-[12px] text-paper"
      >
        {rows.map((row) => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
      </select>
    </div>
  );
}
