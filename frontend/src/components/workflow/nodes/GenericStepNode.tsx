"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { Puzzle } from "lucide-react";
import { nodeInk, nodeTint } from "@/lib/node-ink";

type GenericStepData = {
  label?: string;
  stepType?: string;
  executionStatus?: string;
  [key: string]: unknown;
};

type GenericStepNodeType = Node<GenericStepData, string>;

/**
 * A step type the builder has no component for — typically a runner registered
 * in `config/workless.php`.
 *
 * React Flow needs an entry in `nodeTypes` for every node type on the canvas,
 * so without this a configured runner would run on the backend and be invisible
 * here. The node deliberately looks generic: it shows the type it is, so nobody
 * mistakes it for one of the hand-designed ones.
 */
function GenericStepNode({ data, selected }: NodeProps<GenericStepNodeType>) {
  const execStatus = data.executionStatus;

  const borderColor =
    execStatus === "failed"
      ? nodeInk("failed")
      : execStatus === "completed"
        ? nodeInk(execStatus)
        : execStatus === "running"
          ? nodeInk(execStatus)
          : "#71717a";

  return (
    <div
      className="relative px-5 py-3 rounded-md bg-raised text-paper border border-dashed transition-shadow"
      style={{
        borderColor,
        boxShadow: selected ? `0 0 0 2px ${borderColor}` : undefined,
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!bg-rule-strong !border-rule-strong !w-3 !h-3"
      />
      <div className="flex items-center gap-2">
        <div
          className="flex items-center justify-center w-7 h-7 rounded-md"
          style={{ backgroundColor: nodeTint(execStatus) }}
        >
          <Puzzle className="h-4 w-4" style={{ color: "#a1a1aa" }} />
        </div>
        <div className="flex flex-col">
          <span className="text-sm font-medium text-paper">
            {data.label || data.stepType || "Custom step"}
          </span>
          <span className="text-[10px] uppercase tracking-wide text-faint">
            {data.stepType ?? "custom"}
          </span>
        </div>
        {execStatus === "running" && (
          <span className="w-2 h-2 rounded-md bg-current animate-ping" />
        )}
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!bg-rule-strong !border-rule-strong !w-3 !h-3"
      />
    </div>
  );
}

export default memo(GenericStepNode);
