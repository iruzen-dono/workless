"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { nodeInk, nodeTint } from "@/lib/node-ink";
import { Clock, XCircle } from "lucide-react";

type ScheduleNodeData = {
  label?: string;
  executionStatus?: string;
  [key: string]: unknown;
};

type ScheduleNodeType = Node<ScheduleNodeData, "schedule">;

/**
 * A schedule is a trigger, but the palette promises a clock — so it keeps the
 * clock on the canvas instead of borrowing the trigger's bolt. The ink comes
 * from `node-ink` like every other card, so a theme change moves this one too.
 */
function ScheduleNode({ data, selected }: NodeProps<ScheduleNodeType>) {
  const execStatus = data.executionStatus;

  const getPulseClass = () => {
    if (execStatus === "pending" || execStatus === "running") return "animate-pulse";
    return "";
  };

  const getSelectedShadow = () => {
    if (selected) {
      return "outline outline-1 outline-signal outline-offset-2";
    }
    return "";
  };

  return (
    <div
      className={`relative px-5 py-3 rounded-md bg-raised text-paper border transition-shadow ${getPulseClass()} ${getSelectedShadow()}`}
      style={{ borderColor: nodeInk(execStatus) }}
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
          {execStatus === "failed" ? (
            <XCircle className="h-4 w-4" style={{ color: nodeInk("failed") }} />
          ) : (
            <Clock className="h-4 w-4" style={{ color: nodeInk(execStatus) }} />
          )}
        </div>
        <span className="text-sm font-medium text-paper">
          {data.label || "Schedule"}
        </span>
        {execStatus === "running" && (
          <span className="w-2 h-2 rounded-md bg-current animate-ping" />
        )}
        {execStatus === "completed" && (
          <span className="text-ok text-xs">✓</span>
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

export default memo(ScheduleNode);
