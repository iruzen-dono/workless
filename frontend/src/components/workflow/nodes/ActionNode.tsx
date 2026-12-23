"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { nodeInk, nodeTint } from "@/lib/node-ink";
import {
  Bot,
  Code,
  Database,
  Layers,
  MessageSquare,
  Play,
  RotateCcw,
  Upload,
  XCircle,
  type LucideIcon,
} from "lucide-react";

/**
 * The icon the palette showed for a step type, on the canvas too. These types
 * share one card component, so the glyph has to come from the data.
 */
const STEP_GLYPHS: Record<string, LucideIcon> = {
  loop: RotateCcw,
  slack_message: MessageSquare,
  discord_message: MessageSquare,
  telegram_message: MessageSquare,
  database_query: Database,
  sub_workflow: Layers,
  file_upload: Upload,
  agent: Bot,
  action: Code,
  transform: Code,
};

type ActionNodeData = {
  label?: string;
  executionStatus?: string;
  [key: string]: unknown;
};

type ActionNodeType = Node<ActionNodeData, "action">;

function ActionNode({ data, selected }: NodeProps<ActionNodeType>) {
  const execStatus = data.executionStatus;
  const stepType = typeof data.stepType === "string" ? data.stepType : "action";
  const Glyph = STEP_GLYPHS[stepType] ?? Play;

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
          style={{ backgroundColor: nodeTint(execStatus) }}
        >
          {execStatus === "failed" ? (
            <XCircle className="h-4 w-4" style={{ color: nodeInk("failed") }} />
          ) : (
            <Glyph className="h-4 w-4" style={{ color: getBorderColor() }} />
          )}
        </div>
        <span className="text-sm font-medium text-paper">
          {data.label || "Action"}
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

export default memo(ActionNode);
