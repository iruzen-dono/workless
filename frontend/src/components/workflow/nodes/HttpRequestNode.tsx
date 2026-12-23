"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { nodeInk, nodeTint } from "@/lib/node-ink";
import { Globe, XCircle } from "lucide-react";

type HttpRequestNodeData = {
  label?: string;
  executionStatus?: string;
  [key: string]: unknown;
};

type HttpRequestNodeType = Node<HttpRequestNodeData, "http_request">;

function HttpRequestNode({ data, selected }: NodeProps<HttpRequestNodeType>) {
  const execStatus = data.executionStatus;

  const getBorderColor = () => nodeInk(execStatus);

  const getPulseClass = () => {
    if (execStatus === "pending") return "animate-pulse";
    if (execStatus === "running") return "animate-pulse";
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
            <Globe className="h-4 w-4" style={{ color: getBorderColor() }} />
          )}
        </div>
        <span className="text-sm font-medium text-paper">
          {data.label || "HTTP Request"}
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

export default memo(HttpRequestNode);
