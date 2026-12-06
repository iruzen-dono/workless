"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { nodeInk, nodeTint } from "@/lib/node-ink";
import { GitBranch, XCircle } from "lucide-react";

type ConditionNodeData = {
  label?: string;
  executionStatus?: string;
  [key: string]: unknown;
};

type ConditionNodeType = Node<ConditionNodeData, "condition">;

function ConditionNode({ data, selected }: NodeProps<ConditionNodeType>) {
  const execStatus = data.executionStatus;

  const getBorderColor = () => nodeInk(execStatus);

  const getPulseClass = () => {
    if (execStatus === "pending") return "animate-pulse";
    if (execStatus === "running") return "animate-pulse";
    return "";
  };

  const getSelectedShadow = () => {
    if (selected) {
      // A ring, not a shadow: the canvas has no elevation anywhere.
      return "outline outline-1 outline-signal outline-offset-2";
    }
    return "";
  };

  return (
    <div
      className={`relative px-5 py-3 -skew-x-[8deg] bg-raised text-paper border-2 transition-shadow ${getPulseClass()} ${getSelectedShadow()}`}
      style={{ borderColor: getBorderColor() }}
    >
      <div className="skew-x-[8deg]">
        <Handle
          type="target"
          position={Position.Top}
          className="!bg-rule-strong !border-rule-strong !w-3 !h-3"
        />
        <div className="flex items-center gap-2">
          <div
            className="flex items-center justify-center w-7 h-7 rounded-none"
            style={{ backgroundColor: execStatus === "failed" ? nodeTint("failed") : nodeTint(execStatus) }}
          >
            {execStatus === "failed" ? (
              <XCircle className="h-4 w-4" style={{ color: nodeInk("failed") }} />
            ) : (
              <GitBranch className="h-4 w-4" style={{ color: getBorderColor() }} />
            )}
          </div>
          <span className="text-sm font-medium text-paper">
            {data.label || "Condition"}
          </span>
          {execStatus === "running" && (
            <span className="w-2 h-2 rounded-none bg-current animate-ping" />
          )}
          {execStatus === "completed" && (
            <span className="text-ok text-xs">✓</span>
          )}
        </div>
        <div className="flex justify-between mt-1 text-[10px] text-faint">
          <span style={{ color: nodeInk(execStatus) }}>✓ oui</span>
          <span style={{ color: nodeInk("failed") }}>✗ non</span>
        </div>
        <Handle
          type="source"
          position={Position.Bottom}
          id="yes"
          className="!bg-ok !border-ok !w-3 !h-3 !left-[30%]"
        />
        <Handle
          type="source"
          position={Position.Bottom}
          id="error"
          className="!bg-current !border-brick !w-3 !h-3 !left-[70%]"
        />
      </div>
    </div>
  );
}

export default memo(ConditionNode);
