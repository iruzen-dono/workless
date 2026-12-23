"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { nodeInk, nodeTint } from "@/lib/node-ink";
import { ShieldAlert, XCircle } from "lucide-react";

type ErrorHandlerNodeData = {
  label?: string;
  executionStatus?: string;
  [key: string]: unknown;
};

type ErrorHandlerNodeType = Node<ErrorHandlerNodeData, "error_handler">;

function ErrorHandlerNode({ data, selected }: NodeProps<ErrorHandlerNodeType>) {
  const execStatus = data.executionStatus;

  const getBorderColor = () => nodeInk(execStatus);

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
      className={`relative px-5 py-3 rounded-lg bg-raised text-paper border border-dashed transition-shadow ${getPulseClass()} ${getSelectedShadow()}`}
      style={{ borderColor: getBorderColor() }}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!bg-rule-strong !border-rule-strong !w-3 !h-3"
      />
      <div className="flex items-center gap-2">
        <div
          className="flex items-center justify-center w-7 h-7 rounded-md"
          style={{ backgroundColor: execStatus === "failed" ? nodeTint("failed") : nodeTint(execStatus) }}
        >
          {execStatus === "failed" ? (
            <XCircle className="h-4 w-4" style={{ color: nodeInk("failed") }} />
          ) : (
            <ShieldAlert className="h-4 w-4" style={{ color: getBorderColor() }} />
          )}
        </div>
        <span className="text-sm font-medium text-paper">
          {data.label || "Error Handler"}
        </span>
        {execStatus === "running" && (
          <span className="w-2 h-2 rounded-md bg-current animate-ping" />
        )}
        {execStatus === "completed" && (
          <span className="text-ok text-xs">✓</span>
        )}
      </div>
      {/* Error handlers can have source outputs too (for downstream after catching) */}
      <Handle
        type="source"
        position={Position.Bottom}
        className="!bg-rule-strong !border-rule-strong !w-3 !h-3"
      />
      <div className="absolute -top-2 -right-2">
        <span className="text-[10px] font-bold uppercase bg-current text-paper px-1.5 py-0.5 rounded-md">
          ERR
        </span>
      </div>
    </div>
  );
}

export default memo(ErrorHandlerNode);
